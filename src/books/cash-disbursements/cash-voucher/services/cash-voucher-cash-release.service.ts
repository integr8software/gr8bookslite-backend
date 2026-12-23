import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { writeModuleAuditEvent } from '../../../../common/utils/audit-trail.util';
import { formatManilaDateTime, parseManilaDateTime } from '../../../../common/utils/date.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { roundMoney } from '../../../../common/utils/money.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { canAccessModuleAction, ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { FundLifecycleSyncService } from '../../../financial-setup/funds/services/fund-lifecycle-sync.service';
import { CashAdvanceSettlementService } from '../../cash-advance/cash-advance-settlement.service';
import { RequestForPaymentCopySourceService } from '../../request-for-payment/copy-from/request-for-payment-copy-source.service';
import { SetCashVoucherCashReleaseDto } from '../dto/cash-voucher-cash-release.dto';
import {
  CashReleasableCashVoucherStatuses,
  CashVoucherCashStatusLabels,
  CashVoucherCashStatusTransitions,
  getCashVoucherCashStatus,
} from '../utils/cash-voucher-cash-release.util';

const CashVoucherModuleCode = 'CV';
const toDateTimeText = (value: Date | null | undefined) => (value ? value.toISOString() : null);

/**
 * Records the Cash Release of a Cash Voucher: Unreleased or Released (decision 2026-12-02).
 * No journal entry is written: the CV already posted the cash credit; releasing only hands over the cash.
 * Every change re-runs the Cash Advance, fund and Request for Payment steps, because a posted CV moves them
 * forward only once its cash is released, the same as Disbursement Voucher checks.
 */
@Injectable()
export class CashVoucherCashReleaseService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly cashAdvanceSettlement: CashAdvanceSettlementService,
    private readonly fundLifecycle: FundLifecycleSyncService,
    private readonly requestForPaymentCopySource: RequestForPaymentCopySourceService,
  ) {}

  async get(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CashVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view Cash Vouchers.');
    return this.build(user, companyId, parsePositiveBigIntId(id, 'Cash Voucher ID'));
  }

  async setRelease(user: AuthUser, id: string, dto: SetCashVoucherCashReleaseDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CashVoucherModuleCode, PermissionAction.UPDATE, 'You do not have permission to release Cash Voucher cash.');
    const cvId = parsePositiveBigIntId(id, 'Cash Voucher ID');
    await this.applyStatus(user, companyId, cvId, dto);
    return this.build(user, companyId, cvId);
  }

  /** Changes the cash release. Callers check access and permission first. */
  async applyStatus(user: AuthUser, companyId: number, cvId: bigint, dto: SetCashVoucherCashReleaseDto) {
    const voucher = await this.findVoucher(companyId, cvId);
    if (!CashReleasableCashVoucherStatuses.includes(voucher.status)) {
      throw new BadRequestException('Cash can be released only on a Posted or Closed Cash Voucher.');
    }
    const previousStatus = getCashVoucherCashStatus(voucher);
    const status = dto.status;
    // RELEASED -> RELEASED corrects the release date or recipient.
    const isReleaseEdit = previousStatus === 'RELEASED' && status === 'RELEASED';
    if (!isReleaseEdit && !CashVoucherCashStatusTransitions[previousStatus].includes(status)) {
      throw new BadRequestException(`The cash on this Cash Voucher is already ${CashVoucherCashStatusLabels[status].toLowerCase()}.`);
    }
    const isRevert = previousStatus === 'RELEASED' && status === 'UNRELEASED';
    const correctionReason = cleanOptional(dto.correctionReason) ?? null;
    if ((isRevert || isReleaseEdit) && !correctionReason) {
      throw new BadRequestException('Enter a correction reason to change or undo a cash release.');
    }
    const releasedTo = cleanOptional(dto.releasedTo) ?? null;
    if (status === 'RELEASED' && (!dto.releasedAt || !releasedTo)) {
      throw new BadRequestException('Enter the release date and who the cash was released to.');
    }
    const releasedAt = status === 'RELEASED' ? parseManilaDateTime(dto.releasedAt!, 'releasedAt') : null;
    // The release input has minute precision, so a release in the same minute as posting is allowed.
    const postedMinute = voucher.postedAt ? Math.floor(voucher.postedAt.getTime() / 60_000) * 60_000 : null;
    if (releasedAt && postedMinute !== null && releasedAt.getTime() < postedMinute) {
      throw new BadRequestException('The release date cannot be before the Cash Voucher was posted.');
    }
    const remarks = cleanOptional(dto.remarks) ?? null;

    await this.prisma.$transaction(async (tx) => {
      // Lock the CV row so two releases of the same voucher cannot interleave.
      const locked = await tx.cashVoucher.update({ where: { id: cvId }, data: { updatedAt: new Date() }, select: { releasedAt: true, status: true } });
      if (!CashReleasableCashVoucherStatuses.includes(locked.status) || getCashVoucherCashStatus(locked) !== previousStatus)
        throw new BadRequestException('The cash release changed. Refresh and try again.');
      if (isRevert) await this.cashAdvanceSettlement.assertDisbursementVoucherCheckRevertible(tx, companyId, cvId, 'CV');
      await tx.cashVoucher.update({
        where: { id: cvId },
        data: {
          releasedAt,
          releasedTo: status === 'RELEASED' ? releasedTo : null,
          releasedByUserId: status === 'RELEASED' ? user.id : null,
          releaseRemarks: remarks,
          releaseCorrectionReason: isRevert || isReleaseEdit ? correctionReason : voucher.releaseCorrectionReason,
          updatedByUserId: user.id,
        },
      });
      const action = isRevert || isReleaseEdit ? 'Cash Release Corrected' : 'Cash Released';
      const description =
        status === 'RELEASED' ? `${action}: cash released to ${releasedTo} on ${formatManilaDateTime(releasedAt!)}.` : `${action}: cash marked unreleased.`;
      await writeModuleAuditEvent(
        this.core,
        { module: 'Cash Voucher', entityType: 'CashVoucher' },
        {
          user,
          companyId,
          recordId: cvId,
          transNo: voucher.transactionNo,
          action,
          description,
          details: {
            amount: roundMoney(Number(voucher.amount)),
            previousStatus,
            previousReleasedAt: toDateTimeText(voucher.releasedAt),
            previousReleasedTo: voucher.releasedTo ?? null,
            status,
            releasedAt: toDateTimeText(releasedAt),
            releasedTo: status === 'RELEASED' ? releasedTo : null,
            remarks,
            correctionReason,
          },
          client: tx,
        },
      );
      await this.cashAdvanceSettlement.onVoucherReleaseChanged(tx, user, 'CV', cvId);
      // A fund payment is received once its cash is released; undoing the release returns the fund to Pending.
      await this.fundLifecycle.syncForVoucher(tx, user, 'CV', cvId);
      // A Request for Payment closes once its paying CV is released; undoing the release reopens it.
      await this.requestForPaymentCopySource.syncForVoucher(tx, 'CV', cvId);
    });
  }

  private async findVoucher(companyId: number, cvId: bigint) {
    const voucher = await this.prisma.cashVoucher.findFirst({ where: { id: cvId, companyId, deletedAt: null } });
    if (!voucher) throw new NotFoundException('Cash Voucher not found.');
    return voucher;
  }

  private async build(user: AuthUser, companyId: number, cvId: bigint) {
    const voucher = await this.findVoucher(companyId, cvId);
    const releasedBy = voucher.releasedByUserId ? ((await this.core.users([voucher.releasedByUserId]))[0]?.name ?? null) : null;
    // The release endpoint needs Cash Voucher Update, so a user without it is never offered a release.
    const canRelease =
      CashReleasableCashVoucherStatuses.includes(voucher.status) && canAccessModuleAction(user, companyId, CashVoucherModuleCode, PermissionAction.UPDATE);
    const releaseStatus = getCashVoucherCashStatus(voucher);
    return {
      cvId: voucher.id.toString(),
      cvNo: voucher.transactionNo,
      payee: voucher.partyNameSnapshot,
      amount: roundMoney(Number(voucher.amount)),
      canRelease,
      releaseStatus,
      allowedStatuses: canRelease ? CashVoucherCashStatusTransitions[releaseStatus] : [],
      releasedAt: releaseStatus === 'RELEASED' ? toDateTimeText(voucher.releasedAt) : null,
      releasedTo: releaseStatus === 'RELEASED' ? voucher.releasedTo : null,
      releasedBy: releaseStatus === 'RELEASED' ? releasedBy : null,
      remarks: voucher.releaseRemarks,
      lastCorrectionReason: voucher.releaseCorrectionReason,
    };
  }
}
