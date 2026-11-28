import { Injectable } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CheckReleasableStatuses, DisbursementVoucherCheckReleaseService } from '../disbursement-voucher/services/disbursement-voucher-check-release.service';
import {
  DisbursementVoucherCheckStatuses,
  DisbursementVoucherCheckStatusTransitions,
  toDisbursementVoucherCheckStatus,
  type DisbursementVoucherCheckStatus,
} from '../disbursement-voucher/utils/disbursement-voucher-check-status.util';
import { listDisbursementVoucherChecks, normalizeCheckNo } from '../disbursement-voucher/utils/disbursement-voucher-checks.util';
import type {
  PaymentAndCheckReleaseRecordDto,
  GetPaymentAndCheckReleaseListQueryDto,
  SetPaymentAndCheckReleaseStatusDto,
} from './dto/payment-and-check-release.dto';

export const PaymentAndCheckReleaseModuleCode = 'CHKR';
const ViewDenied = 'You do not have permission to view Payment / Check Release.';
const UpdateDenied = 'You do not have permission to change check statuses.';
const DefaultLimit = 10;
const toDateText = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);

const voucherInclude = {
  details: {
    orderBy: { lineNumber: 'asc' },
    include: { cashAdvance: { select: { transactionNo: true } } },
  },
  checkReleases: true,
  cashAdvance: { select: { transactionNo: true } },
} satisfies Prisma.DisbursementVoucherInclude;

/**
 * Check Releasing: every check issued by Posted or Closed Disbursement Vouchers, with its status.
 * Checks are not stored as rows (single check on the DV header, multi-check on the lines), so the list
 * expands vouchers into checks and filters, sorts and pages them in memory.
 * Status changes go through DisbursementVoucherCheckReleaseService so the rules and audit trail stay in one place.
 */
@Injectable()
export class PaymentAndCheckReleaseService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly checkRelease: DisbursementVoucherCheckReleaseService,
  ) {}

  async findAll(user: AuthUser, query: GetPaymentAndCheckReleaseListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PaymentAndCheckReleaseModuleCode, PermissionAction.VIEW, ViewDenied);

    const vouchers = await this.prisma.disbursementVoucher.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: { in: CheckReleasableStatuses },
        ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}),
      },
      include: voucherInclude,
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    });

    const search = cleanOptional(query.search)?.toLowerCase();
    const bankName = cleanOptional(query.bankName)?.toLowerCase();
    const rows = vouchers
      .flatMap((voucher) => this.toRecords(voucher))
      .filter((row) => {
        if (query.startDate && (!row.checkDate || row.checkDate < query.startDate)) return false;
        if (query.endDate && (!row.checkDate || row.checkDate > query.endDate)) return false;
        if (bankName && !row.bankName.toLowerCase().includes(bankName)) return false;
        if (!search) return true;
        return [row.checkNo, row.dvNo, row.payee, row.bankName, row.releasedTo ?? '', ...row.cashAdvanceNos].some((value) =>
          value.toLowerCase().includes(search),
        );
      });

    const statusCounts = Object.fromEntries(DisbursementVoucherCheckStatuses.map((status) => [status, 0])) as Record<DisbursementVoucherCheckStatus, number>;
    for (const row of rows) statusCounts[row.releaseStatus] += 1;

    const filtered = query.status ? rows.filter((row) => row.releaseStatus === query.status) : rows;
    const sortBy = query.sortBy ?? 'checkDate';
    const direction = query.sortOrder === 'asc' ? 1 : -1;
    filtered.sort((left, right) => {
      const a = left[sortBy] ?? '';
      const b = right[sortBy] ?? '';
      const compared = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true });
      return compared * direction || left.id.localeCompare(right.id);
    });

    const page = query.page ?? 1;
    const limit = query.limit ?? DefaultLimit;
    return {
      records: filtered.slice((page - 1) * limit, page * limit),
      pagination: { page, limit, total: filtered.length, totalPages: Math.ceil(filtered.length / limit) || 1 },
      statusCounts,
    };
  }

  async setStatus(user: AuthUser, dto: SetPaymentAndCheckReleaseStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, PaymentAndCheckReleaseModuleCode, PermissionAction.UPDATE, UpdateDenied);
    const dvId = parsePositiveBigIntId(dto.dvId, 'Disbursement Voucher ID');
    await this.checkRelease.applyStatus(user, companyId, dvId, dto);
    const voucher = await this.prisma.disbursementVoucher.findFirstOrThrow({ where: { id: dvId, companyId }, include: voucherInclude });
    const record = this.toRecords(voucher).find((row) => normalizeCheckNo(row.checkNo) === normalizeCheckNo(dto.checkNo));
    return record!;
  }

  private toRecords(voucher: Prisma.DisbursementVoucherGetPayload<{ include: typeof voucherInclude }>): PaymentAndCheckReleaseRecordDto[] {
    const cashAdvanceNos = [
      ...new Set(
        [voucher.cashAdvance?.transactionNo, ...voucher.details.map((line) => line.cashAdvance?.transactionNo)].filter((value): value is string =>
          Boolean(value),
        ),
      ),
    ];
    return listDisbursementVoucherChecks(voucher).map((check) => {
      const release = voucher.checkReleases.find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(check.checkNo));
      const releaseStatus = toDisbursementVoucherCheckStatus(release?.status);
      return {
        id: `${voucher.id}:${normalizeCheckNo(check.checkNo)}`,
        dvId: voucher.id.toString(),
        dvNo: voucher.transactionNo,
        dvStatus: voucher.status,
        branchUnitId: voucher.branchUnitId,
        ...check,
        releaseStatus,
        allowedStatuses: DisbursementVoucherCheckStatusTransitions[releaseStatus],
        releasedAt: toDateText(release?.releasedAt),
        releasedTo: release?.releasedTo ?? null,
        clearedAt: toDateText(release?.clearedAt),
        cancelledAt: release?.cancelledAt ? release.cancelledAt.toISOString() : null,
        remarks: release?.remarks ?? null,
        lastCorrectionReason: release?.lastCorrectionReason ?? null,
        cashAdvanceNos,
      };
    });
  }
}
