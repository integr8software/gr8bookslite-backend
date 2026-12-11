import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { roundMoney } from '../../../common/utils/money.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CashVoucherCashReleaseService } from '../cash-voucher/services/cash-voucher-cash-release.service';
import {
  CashReleasableCashVoucherStatuses,
  CashVoucherCashStatusTransitions,
  getCashVoucherCashStatus,
  type CashVoucherCashStatus,
} from '../cash-voucher/utils/cash-voucher-cash-release.util';
import { CheckReleasableStatuses, DisbursementVoucherCheckReleaseService } from '../disbursement-voucher/services/disbursement-voucher-check-release.service';
import {
  DisbursementVoucherCheckStatuses,
  DisbursementVoucherCheckStatusTransitions,
  toDisbursementVoucherCheckStatus,
  type DisbursementVoucherCheckStatus,
} from '../disbursement-voucher/utils/disbursement-voucher-check-status.util';
import { listDisbursementVoucherChecks, normalizeCheckNo } from '../disbursement-voucher/utils/disbursement-voucher-checks.util';
import type { CashAndCheckReleaseRecordDto, GetCashAndCheckReleaseListQueryDto, SetCashAndCheckReleaseStatusDto } from './dto/cash-and-check-release.dto';

export const CashAndCheckReleaseModuleCode = 'CCR';
const ViewDenied = 'You do not have permission to view Cash and Check Release.';
const UpdateDenied = 'You do not have permission to change release statuses.';
const DefaultLimit = 10;

const disbursementInclude = {
  details: {
    orderBy: { lineNumber: 'asc' },
    include: { cashAdvance: { select: { transactionNo: true } } },
  },
  checkReleases: true,
  cashAdvance: { select: { transactionNo: true } },
} satisfies Prisma.DisbursementVoucherInclude;

const cashInclude = {
  details: { select: { cashAdvance: { select: { transactionNo: true } } } },
  cashAdvance: { select: { transactionNo: true } },
} satisfies Prisma.CashVoucherInclude;

const toDateText = (value: Date) => value.toISOString().slice(0, 10);
const cashAdvanceNumbers = (voucher: { cashAdvance: { transactionNo: string } | null; details: Array<{ cashAdvance: { transactionNo: string } | null }> }) => [
  ...new Set(
    [voucher.cashAdvance?.transactionNo, ...voucher.details.map((line) => line.cashAdvance?.transactionNo)].filter((value): value is string => Boolean(value)),
  ),
];

/**
 * Cash and Check Release (CCR, decision 2026-12-02): the cash of every Posted or Closed Cash Voucher and every check
 * issued by Posted or Closed Disbursement Vouchers, with its status. Checks are not stored as rows (single check on
 * the DV header, multi-check on the lines), so the list expands vouchers and filters, sorts and pages in memory.
 * Status changes go through CashVoucherCashReleaseService and DisbursementVoucherCheckReleaseService so the rules and
 * audit trail stay in one place. Check clearing stays in DisbursementVoucherCheckReleaseService.applyStatus, ready for
 * Bank Reconciliation to call when it exists.
 */
@Injectable()
export class CashAndCheckReleaseService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly checkRelease: DisbursementVoucherCheckReleaseService,
    private readonly cashRelease: CashVoucherCashReleaseService,
  ) {}

  async findAll(user: AuthUser, query: GetCashAndCheckReleaseListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CashAndCheckReleaseModuleCode, PermissionAction.VIEW, ViewDenied);

    const scope = { companyId, deletedAt: null, ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}) };
    const orderBy: Prisma.CashVoucherOrderByWithRelationInput[] = [{ documentDate: 'desc' }, { id: 'desc' }];
    const [cashVouchers, disbursementVouchers] = await Promise.all([
      query.voucherType === 'DV'
        ? []
        : this.prisma.cashVoucher.findMany({ where: { ...scope, status: { in: CashReleasableCashVoucherStatuses } }, include: cashInclude, orderBy }),
      query.voucherType === 'CV'
        ? []
        : this.prisma.disbursementVoucher.findMany({ where: { ...scope, status: { in: CheckReleasableStatuses } }, include: disbursementInclude, orderBy }),
    ]);

    const search = cleanOptional(query.search)?.toLowerCase();
    const bankName = cleanOptional(query.bankName)?.toLowerCase();
    const rows = [
      ...cashVouchers.map((voucher) => this.toCashRecord(voucher)),
      ...disbursementVouchers.flatMap((voucher) => this.toCheckRecords(voucher)),
    ].filter((row) => {
      const date = row.checkDate ?? row.documentDate;
      if (query.startDate && date < query.startDate) return false;
      if (query.endDate && date > query.endDate) return false;
      if (bankName && !row.bankName.toLowerCase().includes(bankName)) return false;
      if (!search) return true;
      return [row.checkNo, row.voucherNo, row.payee, row.bankName, row.releasedTo ?? '', ...row.cashAdvanceNos].some((value) =>
        value.toLowerCase().includes(search),
      );
    });

    const statusCounts = Object.fromEntries(DisbursementVoucherCheckStatuses.map((status) => [status, 0])) as Record<DisbursementVoucherCheckStatus, number>;
    for (const row of rows) statusCounts[row.releaseStatus] += 1;

    const filtered = query.status ? rows.filter((row) => row.releaseStatus === query.status) : rows;
    const sortBy = query.sortBy ?? 'checkDate';
    const direction = query.sortOrder === 'asc' ? 1 : -1;
    const sortValue = (row: CashAndCheckReleaseRecordDto) => (sortBy === 'checkDate' ? (row.checkDate ?? row.documentDate) : (row[sortBy] ?? ''));
    filtered.sort((left, right) => {
      const a = sortValue(left);
      const b = sortValue(right);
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

  async setStatus(user: AuthUser, dto: SetCashAndCheckReleaseStatusDto): Promise<CashAndCheckReleaseRecordDto> {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CashAndCheckReleaseModuleCode, PermissionAction.UPDATE, UpdateDenied);

    if (dto.voucherType === 'CV') {
      const cvId = parsePositiveBigIntId(dto.voucherId, 'Cash Voucher ID');
      if (dto.status !== 'RELEASED' && dto.status !== 'UNRELEASED') {
        throw new BadRequestException('Cash can only be released or unreleased. To void the cash, cancel the Cash Voucher.');
      }
      await this.cashRelease.applyStatus(user, companyId, cvId, {
        status: dto.status,
        releasedAt: dto.releasedAt,
        releasedTo: dto.releasedTo,
        remarks: dto.remarks,
        correctionReason: dto.correctionReason,
      });
      const voucher = await this.prisma.cashVoucher.findFirstOrThrow({ where: { id: cvId, companyId }, include: cashInclude });
      return this.toCashRecord(voucher);
    }

    const checkNo = cleanOptional(dto.checkNo);
    if (!checkNo) throw new BadRequestException('Enter the check number.');
    const dvId = parsePositiveBigIntId(dto.voucherId, 'Disbursement Voucher ID');
    await this.checkRelease.applyStatus(user, companyId, dvId, {
      checkNo,
      status: dto.status,
      releasedAt: dto.releasedAt,
      clearedAt: dto.clearedAt,
      releasedTo: dto.releasedTo,
      remarks: dto.remarks,
      correctionReason: dto.correctionReason,
    });
    const voucher = await this.prisma.disbursementVoucher.findFirstOrThrow({ where: { id: dvId, companyId }, include: disbursementInclude });
    return this.toCheckRecords(voucher).find((row) => normalizeCheckNo(row.checkNo) === normalizeCheckNo(checkNo))!;
  }

  private toCashRecord(voucher: Prisma.CashVoucherGetPayload<{ include: typeof cashInclude }>): CashAndCheckReleaseRecordDto {
    const releaseStatus: CashVoucherCashStatus = getCashVoucherCashStatus(voucher);
    const released = releaseStatus === 'RELEASED';
    return {
      id: `CV:${voucher.id}`,
      voucherType: 'CV',
      voucherId: voucher.id.toString(),
      voucherNo: voucher.transactionNo,
      voucherStatus: voucher.status,
      branchUnitId: voucher.branchUnitId,
      documentDate: toDateText(voucher.documentDate),
      checkNo: '',
      checkDate: null,
      bankName: '',
      payee: voucher.partyNameSnapshot,
      amount: roundMoney(Number(voucher.amount)),
      releaseStatus,
      allowedStatuses: CashVoucherCashStatusTransitions[releaseStatus],
      releasedAt: released && voucher.releasedAt ? voucher.releasedAt.toISOString() : null,
      releasedTo: released ? voucher.releasedTo : null,
      clearedAt: null,
      cancelledAt: null,
      remarks: voucher.releaseRemarks,
      lastCorrectionReason: voucher.releaseCorrectionReason,
      cashAdvanceNos: cashAdvanceNumbers(voucher),
    };
  }

  private toCheckRecords(voucher: Prisma.DisbursementVoucherGetPayload<{ include: typeof disbursementInclude }>): CashAndCheckReleaseRecordDto[] {
    const cashAdvanceNos = cashAdvanceNumbers(voucher);
    return listDisbursementVoucherChecks(voucher).map((check) => {
      const release = voucher.checkReleases.find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(check.checkNo));
      const releaseStatus = toDisbursementVoucherCheckStatus(release?.status);
      return {
        id: `DV:${voucher.id}:${normalizeCheckNo(check.checkNo)}`,
        voucherType: 'DV' as const,
        voucherId: voucher.id.toString(),
        voucherNo: voucher.transactionNo,
        voucherStatus: voucher.status,
        branchUnitId: voucher.branchUnitId,
        documentDate: toDateText(voucher.documentDate),
        ...check,
        releaseStatus,
        allowedStatuses: DisbursementVoucherCheckStatusTransitions[releaseStatus],
        releasedAt: release?.releasedAt ? release.releasedAt.toISOString() : null,
        releasedTo: release?.releasedTo ?? null,
        clearedAt: release?.clearedAt ? release.clearedAt.toISOString() : null,
        cancelledAt: release?.cancelledAt ? release.cancelledAt.toISOString() : null,
        remarks: release?.remarks ?? null,
        lastCorrectionReason: release?.lastCorrectionReason ?? null,
        cashAdvanceNos,
      };
    });
  }
}
