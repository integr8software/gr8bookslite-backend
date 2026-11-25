import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DisbursementVoucherStatus } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { writeModuleAuditEvent } from '../../../../common/utils/audit-trail.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { SetDisbursementVoucherCheckReleaseDto } from '../dto/disbursement-voucher-check-release.dto';
import { listDisbursementVoucherChecks, normalizeCheckNo } from '../utils/disbursement-voucher-checks.util';

const DisbursementVoucherModuleCode = 'DV';
/** Releases can be recorded only after the check exists in the books. */
export const CheckReleasableStatuses: DisbursementVoucherStatus[] = [DisbursementVoucherStatus.POSTED, DisbursementVoucherStatus.CLOSED];
const toDateText = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);

/**
 * Records Released/Unreleased status for Disbursement Voucher checks.
 * No journal entry is written: the DV already posted the disbursement; releasing only hands over the check.
 */
@Injectable()
export class DisbursementVoucherCheckReleaseService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async list(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, DisbursementVoucherModuleCode, PermissionAction.VIEW, 'You do not have permission to view Disbursement Vouchers.');
    return this.buildList(companyId, parsePositiveBigIntId(id, 'Disbursement Voucher ID'));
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
    const voucher = await this.findVoucher(companyId, dvId);
    if (!CheckReleasableStatuses.includes(voucher.status)) {
      throw new BadRequestException('Checks can be released only on a Posted or Closed Disbursement Voucher.');
    }
    const check = listDisbursementVoucherChecks(voucher).find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(dto.checkNo));
    if (!check) throw new BadRequestException(`Check ${dto.checkNo} is not on this Disbursement Voucher.`);

    const existing = voucher.checkReleases.find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(check.checkNo));
    const isReleased = existing?.status === 'RELEASED';
    const correctionReason = cleanOptional(dto.correctionReason) ?? null;
    // Changing or undoing a recorded release is an authorized correction and needs a reason.
    if (isReleased && !correctionReason) {
      throw new BadRequestException('Enter a correction reason to change or undo a released check.');
    }
    if (dto.status === 'UNRELEASED' && !isReleased) {
      throw new BadRequestException(`Check ${check.checkNo} is not released.`);
    }
    const releasedTo = cleanOptional(dto.releasedTo) ?? null;
    if (dto.status === 'RELEASED' && (!dto.releasedAt || !releasedTo)) {
      throw new BadRequestException('Enter the release date and who the check was released to.');
    }

    const data =
      dto.status === 'RELEASED'
        ? {
            status: 'RELEASED',
            releasedAt: new Date(dto.releasedAt!),
            releasedTo,
            releasedByUserId: user.id,
            remarks: cleanOptional(dto.remarks) ?? null,
          }
        : { status: 'UNRELEASED', releasedAt: null, releasedTo: null, releasedByUserId: null, remarks: cleanOptional(dto.remarks) ?? null };

    await this.prisma.$transaction(async (tx) => {
      if (existing) {
        await tx.disbursementVoucherCheckRelease.update({
          where: { id: existing.id },
          data: { ...data, lastCorrectionReason: correctionReason ?? existing.lastCorrectionReason, updatedByUserId: user.id },
        });
      } else {
        await tx.disbursementVoucherCheckRelease.create({
          data: { ...data, companyId, dvId, checkNo: check.checkNo, updatedByUserId: user.id },
        });
      }
      const action = isReleased ? 'Check Release Corrected' : 'Check Released';
      await writeModuleAuditEvent(
        this.core,
        { module: 'Disbursement Voucher', entityType: 'DisbursementVoucher' },
        {
          user,
          companyId,
          recordId: dvId,
          transNo: voucher.transactionNo,
          action,
          description:
            dto.status === 'RELEASED'
              ? `${action}: check ${check.checkNo} released to ${releasedTo} on ${dto.releasedAt}.`
              : `${action}: check ${check.checkNo} marked unreleased.`,
          details: {
            checkNo: check.checkNo,
            amount: check.amount,
            previousStatus: existing?.status ?? 'UNRELEASED',
            previousReleasedAt: toDateText(existing?.releasedAt),
            previousReleasedTo: existing?.releasedTo ?? null,
            status: dto.status,
            releasedAt: dto.status === 'RELEASED' ? dto.releasedAt! : null,
            releasedTo: dto.status === 'RELEASED' ? releasedTo : null,
            remarks: data.remarks,
            correctionReason,
          },
          client: tx,
        },
      );
    });

    return this.buildList(companyId, dvId);
  }

  private async findVoucher(companyId: number, dvId: bigint) {
    const voucher = await this.prisma.disbursementVoucher.findFirst({
      where: { id: dvId, companyId, deletedAt: null },
      include: { details: { orderBy: { lineNumber: 'asc' } }, checkReleases: true },
    });
    if (!voucher) throw new NotFoundException('Disbursement Voucher not found.');
    return voucher;
  }

  private async buildList(companyId: number, dvId: bigint) {
    const voucher = await this.findVoucher(companyId, dvId);
    const releasers = [...new Set(voucher.checkReleases.map((item) => item.releasedByUserId).filter((value): value is number => value !== null))];
    const names = new Map((releasers.length ? await this.core.users(releasers) : []).map((actor) => [actor.id, actor.name]));
    return {
      dvId: voucher.id.toString(),
      dvNo: voucher.transactionNo,
      canRelease: CheckReleasableStatuses.includes(voucher.status),
      checks: listDisbursementVoucherChecks(voucher).map((check) => {
        const release = voucher.checkReleases.find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(check.checkNo));
        return {
          ...check,
          releaseStatus: release?.status === 'RELEASED' ? ('RELEASED' as const) : ('UNRELEASED' as const),
          releasedAt: toDateText(release?.releasedAt),
          releasedTo: release?.releasedTo ?? null,
          releasedBy: release?.releasedByUserId ? (names.get(release.releasedByUserId) ?? null) : null,
          remarks: release?.remarks ?? null,
          lastCorrectionReason: release?.lastCorrectionReason ?? null,
        };
      }),
    };
  }
}
