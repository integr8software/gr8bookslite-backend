import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DisbursementVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { writeModuleAuditEvent } from '../../../../common/utils/audit-trail.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { canAccessModuleAction, ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { formatManilaDateTime, parseManilaDateTime } from '../../../../common/utils/date.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { FundLifecycleSyncService } from '../../../financial-setup/funds/services/fund-lifecycle-sync.service';
import { CashAdvanceSettlementService } from '../../cash-advance/cash-advance-settlement.service';
import { SetDisbursementVoucherCheckReleaseDto } from '../dto/disbursement-voucher-check-release.dto';
import { RequestForPaymentCopySourceService } from '../../request-for-payment/copy-from/request-for-payment-copy-source.service';
import {
  DisbursementVoucherCheckStatusLabels,
  DisbursementVoucherCheckStatusTransitions,
  toDisbursementVoucherCheckStatus,
} from '../utils/disbursement-voucher-check-status.util';
import { listDisbursementVoucherChecks, normalizeCheckNo } from '../utils/disbursement-voucher-checks.util';

const DisbursementVoucherModuleCode = 'DV';
/** Releases can be recorded only after the check exists in the books. */
export const CheckReleasableStatuses: DisbursementVoucherStatus[] = [DisbursementVoucherStatus.POSTED, DisbursementVoucherStatus.CLOSED];
/** Release and clearing keep their time (decision 2026-11-28); responses return the full ISO date-time. */
const toDateTimeText = (value: Date | null | undefined) => (value ? value.toISOString() : null);

/** Allows for clock drift between the browser and the server. */
const FutureDateToleranceMs = 60_000;

/**
 * Records the status of Disbursement Voucher checks: Unreleased, Released, Cleared or Cancelled.
 * No journal entry is written: the DV already posted the disbursement; releasing only hands over the check.
 * Every change re-runs the Cash Advance release and settlement steps, because a Cash Advance released or
 * reimbursed by check moves forward only when all its checks are released.
 */

@Injectable()
export class DisbursementVoucherCheckReleaseService {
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

  async list(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, DisbursementVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view Disbursement Vouchers.');
    return this.buildList(user, companyId, parsePositiveBigIntId(id, 'Disbursement Voucher ID'));
  }

  async setRelease(user: AuthUser, id: string, dto: SetDisbursementVoucherCheckReleaseDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      DisbursementVoucherModuleCode,
      PermissionAction.UPDATE,
      'You do not have permission to release Disbursement Voucher checks.',
    );
    const dvId = parsePositiveBigIntId(id, 'Disbursement Voucher ID');
    await this.applyStatus(user, companyId, dvId, dto);
    return this.buildList(user, companyId, dvId);
  }

  /** Changes one check's status. Callers check access and permission first. */
  async applyStatus(user: AuthUser, companyId: number, dvId: bigint, dto: SetDisbursementVoucherCheckReleaseDto, transaction?: Prisma.TransactionClient) {
    const voucher = await this.findVoucher(companyId, dvId, transaction);
    if (!CheckReleasableStatuses.includes(voucher.status)) {
      throw new BadRequestException('Checks can be released only on a Posted or Closed Disbursement Voucher.');
    }
    const check = listDisbursementVoucherChecks(voucher).find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(dto.checkNo));
    if (!check) throw new BadRequestException(`Check ${dto.checkNo} is not on this Disbursement Voucher.`);

    const existing = voucher.checkReleases.find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(check.checkNo));
    const previousStatus = toDisbursementVoucherCheckStatus(existing?.status);
    const status = dto.status;
    // RELEASED -> RELEASED corrects the release date or recipient of a released check.
    const isReleaseEdit = previousStatus === 'RELEASED' && status === 'RELEASED';
    if (!isReleaseEdit && !DisbursementVoucherCheckStatusTransitions[previousStatus].includes(status)) {
      if ((status === 'UNRELEASED' || status === 'CLEARED') && previousStatus === 'UNRELEASED') {
        throw new BadRequestException(`Check ${check.checkNo} is not released.`);
      }
      throw new BadRequestException(
        status === previousStatus
          ? `Check ${check.checkNo} is already ${DisbursementVoucherCheckStatusLabels[status].toLowerCase()}.`
          : `A ${DisbursementVoucherCheckStatusLabels[previousStatus].toLowerCase()} check cannot be changed to ${DisbursementVoucherCheckStatusLabels[status].toLowerCase()}.`,
      );
    }
    const correctionReason = cleanOptional(dto.correctionReason) ?? null;
    const isRevert = previousStatus === 'RELEASED' && (status === 'UNRELEASED' || status === 'CANCELLED');
    const isCorrection = isRevert || isReleaseEdit;
    // Undoing a release or voiding any check is an authorized correction and needs a reason.
    if ((isCorrection || status === 'CANCELLED') && !correctionReason) {
      throw new BadRequestException(
        status === 'CANCELLED' ? 'Enter a reason to cancel the check.' : 'Enter a correction reason to change or undo a released check.',
      );
    }
    const releasedTo = cleanOptional(dto.releasedTo) ?? null;
    if (status === 'RELEASED' && (!dto.releasedAt || !releasedTo)) {
      throw new BadRequestException('Enter the release date and who the check was released to.');
    }
    if (status === 'CLEARED' && !dto.clearedAt) {
      throw new BadRequestException('Enter the date the check cleared.');
    }
    const releasedAt = status === 'RELEASED' ? parseManilaDateTime(dto.releasedAt!, 'releasedAt') : null;
    const clearedAt = status === 'CLEARED' ? parseManilaDateTime(dto.clearedAt!, 'clearedAt') : null;
    // A check cannot be released or cleared ahead of time: fund balances treat it as cash only from that moment.
    const latestAllowed = Date.now() + FutureDateToleranceMs;
    if (releasedAt && releasedAt.getTime() > latestAllowed) {
      throw new BadRequestException('The release date cannot be in the future.');
    }
    if (clearedAt && clearedAt.getTime() > latestAllowed) {
      throw new BadRequestException('The clearing date cannot be in the future.');
    }
    if (clearedAt && existing?.releasedAt && clearedAt < existing.releasedAt) {
      throw new BadRequestException('The clearing date cannot be before the release date.');
    }
    const remarks = cleanOptional(dto.remarks) ?? null;

    const data =
      status === 'RELEASED'
        ? { status, releasedAt, releasedTo, releasedByUserId: user.id, remarks }
        : status === 'CLEARED'
          ? { status, clearedAt, clearedByUserId: user.id, ...(remarks ? { remarks } : {}) }
          : status === 'CANCELLED'
            ? { status, cancelledAt: new Date(), cancelledByUserId: user.id, remarks }
            : { status, releasedAt: null, releasedTo: null, releasedByUserId: null, remarks };

    const update = async (tx: Prisma.TransactionClient) => {
      if (isRevert) await this.cashAdvanceSettlement.assertDisbursementVoucherCheckRevertible(tx, companyId, dvId);
      if (existing) {
        await tx.disbursementVoucherCheckRelease.update({
          where: { id: existing.id },
          data: {
            ...data,
            lastCorrectionReason: isCorrection || status === 'CANCELLED' ? correctionReason : (correctionReason ?? existing.lastCorrectionReason),
            updatedByUserId: user.id,
          },
        });
      } else {
        await tx.disbursementVoucherCheckRelease.create({
          data: { ...data, companyId, dvId, checkNo: check.checkNo, lastCorrectionReason: correctionReason, updatedByUserId: user.id },
        });
      }
      const action =
        status === 'UNRELEASED' || isReleaseEdit
          ? 'Check Release Corrected'
          : status === 'CLEARED'
            ? 'Check Cleared'
            : status === 'CANCELLED'
              ? 'Check Cancelled'
              : 'Check Released';
      const description =
        status === 'RELEASED'
          ? `${action}: check ${check.checkNo} released to ${releasedTo} on ${formatManilaDateTime(releasedAt!)}.`
          : status === 'CLEARED'
            ? `${action}: check ${check.checkNo} cleared on ${formatManilaDateTime(clearedAt!)}.`
            : status === 'CANCELLED'
              ? `${action}: check ${check.checkNo} cancelled.`
              : `${action}: check ${check.checkNo} marked unreleased.`;
      await writeModuleAuditEvent(
        this.core,
        { module: 'Disbursement Voucher', entityType: 'DisbursementVoucher' },
        {
          user,
          companyId,
          recordId: dvId,
          transNo: voucher.transactionNo,
          action,
          description,
          details: {
            checkNo: check.checkNo,
            amount: check.amount,
            previousStatus,
            previousReleasedAt: toDateTimeText(existing?.releasedAt),
            previousReleasedTo: existing?.releasedTo ?? null,
            status,
            releasedAt: toDateTimeText(releasedAt),
            releasedTo: status === 'RELEASED' ? releasedTo : null,
            clearedAt: toDateTimeText(clearedAt),
            remarks,
            correctionReason,
          },
          client: tx,
        },
      );
      await this.cashAdvanceSettlement.onVoucherReleaseChanged(tx, user, 'DV', dvId);
      // A fund payment is received once every check is released; undoing a release can return the fund to Pending.
      await this.fundLifecycle.syncForVoucher(tx, user, 'DV', dvId);
      // A Request for Payment closes once every check of its paying DV is released; undoing a release reopens it.
      await this.requestForPaymentCopySource.syncForVoucher(tx, 'DV', dvId);
    };
    if (transaction) await update(transaction);
    else await this.prisma.$transaction(update);
  }

  private async findVoucher(companyId: number, dvId: bigint, transaction?: Prisma.TransactionClient) {
    const client = transaction ?? this.prisma;
    const voucher = await client.disbursementVoucher.findFirst({
      where: { id: dvId, companyId, deletedAt: null },
      include: { details: { orderBy: { lineNumber: 'asc' } }, checkReleases: true },
    });
    if (!voucher) throw new NotFoundException('Disbursement Voucher not found.');
    return voucher;
  }

  private async buildList(user: AuthUser, companyId: number, dvId: bigint) {
    const voucher = await this.findVoucher(companyId, dvId);
    const actorIds = [
      ...new Set(
        voucher.checkReleases.flatMap((item) => [item.releasedByUserId, item.clearedByUserId]).filter((value): value is number => typeof value === 'number'),
      ),
    ];
    const names = new Map((actorIds.length ? await this.core.users(actorIds) : []).map((actor) => [actor.id, actor.name]));
    // The release endpoint needs DV Update, so a user without it is never offered a release.
    const canRelease =
      CheckReleasableStatuses.includes(voucher.status) && canAccessModuleAction(user, companyId, DisbursementVoucherModuleCode, PermissionAction.UPDATE);
    return {
      dvId: voucher.id.toString(),
      dvNo: voucher.transactionNo,
      canRelease,
      checks: listDisbursementVoucherChecks(voucher).map((check) => {
        const release = voucher.checkReleases.find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(check.checkNo));
        const releaseStatus = toDisbursementVoucherCheckStatus(release?.status);
        return {
          ...check,
          releaseStatus,
          allowedStatuses: canRelease ? DisbursementVoucherCheckStatusTransitions[releaseStatus] : [],
          releasedAt: toDateTimeText(release?.releasedAt),
          releasedTo: release?.releasedTo ?? null,
          releasedBy: release?.releasedByUserId ? (names.get(release.releasedByUserId) ?? null) : null,
          clearedAt: toDateTimeText(release?.clearedAt),
          clearedBy: release?.clearedByUserId ? (names.get(release.clearedByUserId) ?? null) : null,
          cancelledAt: release?.cancelledAt ? release.cancelledAt.toISOString() : null,
          remarks: release?.remarks ?? null,
          lastCorrectionReason: release?.lastCorrectionReason ?? null,
        };
      }),
    };
  }
}
