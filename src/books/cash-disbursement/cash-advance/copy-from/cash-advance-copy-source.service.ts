import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { CashAdvanceStatus, CashVoucherStatus, DisbursementVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getCopiedDetailAmount, getCopiedDetailPayableAmount } from '../../../../common/utils/copy-from.util';
import { toDateValue } from '../../../../common/utils/date.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { roundMoney } from '../../../../common/utils/money.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { canAccessModuleAction } from '../../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import type { CashAdvanceCopyFromTarget } from './dto/get-cash-advance-copy-from-candidates-query.dto';
import { GetCashAdvanceCopyFromCandidatesQueryDto } from './dto/get-cash-advance-copy-from-candidates-query.dto';

export const CashAdvanceCopySourceLabel = 'Employee Advance';
export const CashAdvanceReimbursementCopySourceLabel = 'Cash Advance Reimbursement';

const CashAdvanceModuleCode = 'CA';
const CashAdvanceAllocationLockNamespace = 7094n;
const ActiveCashVoucherStatuses = [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED];
const ActiveDisbursementVoucherStatuses = [DisbursementVoucherStatus.DRAFT, DisbursementVoucherStatus.FOR_APPROVAL, DisbursementVoucherStatus.POSTED];
const CopyableCashAdvanceStatuses: CashAdvanceStatus[] = [CashAdvanceStatus.POSTED];

type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;

type CashAdvanceSourceIdentity = {
  id: string;
  transactionNo: string;
  legacyId?: string | null;
};

type CopiedDetailInput = {
  cashAdvanceDetailId?: string | null;
  accountName?: string | null;
  accountTitle?: string | null;
  amount?: number | Prisma.Decimal;
  credit?: number | Prisma.Decimal;
  debit?: number | Prisma.Decimal;
  netPayableAmount?: number | Prisma.Decimal;
  grossAmount?: number | Prisma.Decimal;
  id?: string | bigint | null;
  referenceId?: string | null;
};

type ValidateCopiedDetailsInput = {
  branchUnitId: number | null;
  companyId: number;
  currencyCode: string;
  currentTargetId?: bigint;
  details?: CopiedDetailInput[];
  partyCode: string;
  partyId?: bigint | null;
  referenceModule?: string | null;
  target: CashAdvanceCopyFromTarget;
};

@Injectable()
export class CashAdvanceCopySourceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findCandidates(user: AuthUser, query: GetCashAdvanceCopyFromCandidatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    this.ensureCanReadCashAdvance(user, companyId);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const search = cleanOptional(query.search);
    const partyCode = cleanOptional(query.partyCode);
    const partyName = cleanOptional(query.partyName);
    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;
    const branchUnitId = query.branchUnitId;
    const where: Prisma.CashAdvanceDetailWhereInput = {
      companyId,
      cashAdvance: { deletedAt: null, status: { in: CopyableCashAdvanceStatuses } },
      ...(branchUnitId ? { branchUnitId } : {}),
    };

    const allDetails = await this.prisma.cashAdvanceDetail.findMany({
      where,
      include: { cashAdvance: true, disbursementAccount: true, disbursementType: true },
      orderBy: [{ cashAdvance: { documentDate: 'desc' } }, { id: 'desc' }],
    });
    const groups = new Map<string, typeof allDetails>();
    for (const detail of allDetails) {
      const transactionNo = detail.cashAdvance.transactionNo;
      groups.set(transactionNo, [...(groups.get(transactionNo) ?? []), detail]);
    }
    const matchingGroups = [...groups.values()].filter((details) => {
      const matchesParty = partyId
        ? details.some((detail) => detail.partyId === partyId)
        : partyCode
          ? details.some((detail) => detail.partyCodeSnapshot.toLowerCase() === partyCode.toLowerCase())
          : partyName
            ? details.some((detail) => detail.partyNameSnapshot.toLowerCase() === partyName.toLowerCase())
            : true;
      const matchesSearch =
        !search ||
        details.some((detail) =>
          [
            detail.cashAdvance.transactionNo,
            detail.partyCodeSnapshot,
            detail.partyNameSnapshot,
            detail.particulars ?? '',
            detail.cashAdvance.remarks ?? '',
          ].some((value) => value.toLowerCase().includes(search.toLowerCase())),
        );
      return matchesParty && matchesSearch;
    });
    const total = matchingGroups.length;
    const records = matchingGroups.slice(skip, skip + limit).flatMap((details) => [...details].sort((left, right) => left.lineNumber - right.lineNumber));

    const consumedAmounts = await this.getConsumedAmounts(
      this.prisma,
      companyId,
      records.map((record) => ({ id: record.id.toString(), transactionNo: record.cashAdvance.transactionNo })),
      query.target,
    );

    const candidates = records
      .map((record) => {
        const consumedAmount = consumedAmounts.get(record.id.toString()) ?? 0;
        const amount = roundMoney(Number(record.approvedAmount ?? record.amount));
        const availableAmount = roundMoney(amount - consumedAmount);
        const header = record.cashAdvance;
        const firstDetail = groups.get(header.transactionNo)?.find((detail) => detail.lineNumber === 1);
        const sourceDetail =
          record.disbursementTypeId || record.disbursementTypeSnapshot || record.disbursementAccountId || record.accountCodeSnapshot
            ? record
            : (firstDetail ?? record);
        const referencePrefix = CashAdvanceModuleCode;
        const sourceReference = formatCashAdvanceReference(header.transactionNo);

        return {
          amount,
          availableAmount,
          availableGrossAmount: availableAmount,
          branchUnitId: header.branchUnitId,
          consumedAmount,
          consumedGrossAmount: consumedAmount,
          currency: header.currencyCode,
          details: [
            {
              accountCode:
                record.accountCodeSnapshot ||
                record.disbursementAccount?.accountCode ||
                sourceDetail.accountCodeSnapshot ||
                sourceDetail.disbursementAccount?.accountCode ||
                null,
              accountTitle:
                record.accountTitleSnapshot ||
                record.disbursementAccount?.accountTitle ||
                sourceDetail.accountTitleSnapshot ||
                sourceDetail.disbursementAccount?.accountTitle ||
                null,
              disbursementTypeId: sourceDetail.disbursementTypeId?.toString() ?? null,
              disbursementType: sourceDetail.disbursementType?.name ?? sourceDetail.disbursementTypeSnapshot ?? null,
              amount,
              consumptionAmount: availableAmount,
              grossAmount: availableAmount,
              id: record.id.toString(),
              lineNumber: record.lineNumber,
              particulars: cleanOptional(record.particulars) || cleanOptional(header.remarks),
              referenceNo: sourceReference,
              responsibilityCenter: record.responsibilityCenterSnapshot ?? null,
            },
          ],
          documentDate: toDateValue(header.documentDate),
          exchangeRate: Number(header.exchangeRate),
          grossAmount: amount,
          id: record.id.toString(),
          partyCode: record.partyCodeSnapshot,
          partyId: record.partyId?.toString() ?? null,
          partyName: record.partyNameSnapshot,
          projectCode: header.projectCodeSnapshot ?? null,
          projectName: header.projectNameSnapshot ?? null,
          referencePrefix,
          paymentMethod: header.paymentMethod,
          fromBankId: header.fromBankId?.toString() ?? null,
          fromAccountNo: header.fromAccountNo ?? null,
          toBank: header.toBank ?? null,
          toAccountNo: header.toAccountNo ?? null,
          remarks: cleanOptional(header.remarks),
          source: CashAdvanceCopySourceLabel,
          sourceNo: header.transactionNo,
          transactionNo: header.transactionNo,
        };
      })
      .filter((record) => record.availableAmount > 0);

    return {
      records: candidates,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async validateCopiedDetails(tx: Prisma.TransactionClient, input: ValidateCopiedDetailsInput) {
    if (cleanOptional(input.referenceModule) !== CashAdvanceCopySourceLabel) {
      return;
    }

    const allocations = this.getCopiedDetailAmounts(input.details);
    if (allocations.length === 0) {
      return;
    }

    if (!input.partyId && !input.partyCode) {
      throw new BadRequestException('Party is required when copying from Employee Advance.');
    }

    const legacyIds = allocations.filter((allocation) => /^\d+$/.test(allocation.reference)).map((allocation) => BigInt(allocation.reference));
    const transactionNos = allocations
      .filter((allocation) => !/^\d+$/.test(allocation.reference))
      .map((allocation) => parseCashAdvanceReference(allocation.reference));
    const resolvedSources = await tx.cashAdvanceDetail.findMany({
      where: {
        companyId: input.companyId,
        cashAdvance: { deletedAt: null },
        ...(input.branchUnitId ? { branchUnitId: input.branchUnitId } : {}),
        OR: [
          ...(legacyIds.length > 0 ? [{ id: { in: legacyIds } }] : []),
          ...(transactionNos.length > 0 ? [{ cashAdvance: { transactionNo: { in: transactionNos } } }] : []),
        ],
      },
      select: { id: true },
    });
    const sourceIds = [...new Set(resolvedSources.map((source) => source.id.toString()))];
    for (const sourceId of sourceIds) {
      await this.lockCashAdvanceAllocation(tx, BigInt(sourceId));
    }

    const records = await tx.cashAdvanceDetail.findMany({
      where: {
        id: { in: sourceIds.map((sourceId) => BigInt(sourceId)) },
        companyId: input.companyId,
        cashAdvance: { deletedAt: null },
      },
      select: {
        amount: true,
        approvedAmount: true,
        branchUnitId: true,
        id: true,
        partyCodeSnapshot: true,
        partyId: true,
        cashAdvance: { select: { status: true, currencyCode: true, transactionNo: true, partyId: true, partyCodeSnapshot: true } },
      },
    });
    const recordsByReference = new Map(records.map((record) => [record.id.toString(), record] as const));
    const recordsByTransaction = new Map<string, typeof records>();
    for (const record of records) {
      const reference = formatCashAdvanceReference(record.cashAdvance.transactionNo);
      recordsByTransaction.set(reference, [...(recordsByTransaction.get(reference) ?? []), record]);
    }
    for (const [reference, matches] of recordsByTransaction) {
      if (matches.length === 1) recordsByReference.set(reference, matches[0]);
    }

    if (allocations.some((allocation) => !recordsByReference.has(allocation.reference))) {
      throw new BadRequestException('One or more Employee Advances were not found.');
    }

    const resolvedAllocations = new Map<string, { record: (typeof records)[number]; amount: number }>();
    for (const allocation of allocations) {
      const record = recordsByReference.get(allocation.reference);
      if (!record) {
        throw new BadRequestException('One or more Employee Advances were not found.');
      }

      const sourceId = record.id.toString();
      const current = resolvedAllocations.get(sourceId) ?? { record, amount: 0 };
      resolvedAllocations.set(sourceId, {
        record,
        amount: roundMoney(current.amount + allocation.amount),
      });
    }

    for (const detail of input.details ?? []) {
      const sourceId = cleanOptional(detail.cashAdvanceDetailId);
      const displayedReference = cleanOptional(detail.referenceId);
      if (!sourceId || !displayedReference?.toUpperCase().startsWith(`${CashAdvanceModuleCode}:`)) continue;
      const source = recordsByReference.get(sourceId);
      if (source && formatCashAdvanceReference(source.cashAdvance.transactionNo) !== displayedReference) {
        throw new BadRequestException('Employee Advance detail ID does not match its Reference No.');
      }
    }

    const consumedAmounts = await this.getConsumedAmounts(
      tx,
      input.companyId,
      records.map((record) => ({ id: record.id.toString(), transactionNo: record.cashAdvance.transactionNo })),
      input.target,
      input.currentTargetId,
    );

    for (const allocation of resolvedAllocations.values()) {
      const { record } = allocation;

      if (!CopyableCashAdvanceStatuses.includes(record.cashAdvance.status)) {
        throw new BadRequestException(`${CashAdvanceModuleCode} ${record.cashAdvance.transactionNo} is not available for voucher copying.`);
      }

      if (input.branchUnitId && record.branchUnitId !== input.branchUnitId) {
        throw new BadRequestException(`${CashAdvanceModuleCode} ${record.cashAdvance.transactionNo} belongs to a different branch.`);
      }

      if (
        input.partyId &&
        !records.some(
          (source) =>
            source.cashAdvance.transactionNo === record.cashAdvance.transactionNo &&
            (source.partyId === input.partyId || source.cashAdvance.partyId === input.partyId),
        )
      ) {
        throw new BadRequestException(`${CashAdvanceModuleCode} ${record.cashAdvance.transactionNo} belongs to a different party.`);
      }

      if (
        !input.partyId &&
        input.partyCode &&
        !records.some(
          (source) =>
            source.cashAdvance.transactionNo === record.cashAdvance.transactionNo &&
            (source.partyCodeSnapshot.trim().toLowerCase() === input.partyCode.trim().toLowerCase() ||
              source.cashAdvance.partyCodeSnapshot.trim().toLowerCase() === input.partyCode.trim().toLowerCase()),
        )
      ) {
        throw new BadRequestException(`${CashAdvanceModuleCode} ${record.cashAdvance.transactionNo} belongs to a different party.`);
      }

      if (record.cashAdvance.currencyCode.trim().toUpperCase() !== input.currencyCode.trim().toUpperCase()) {
        throw new BadRequestException(
          `${CashAdvanceModuleCode} ${record.cashAdvance.transactionNo} uses ${record.cashAdvance.currencyCode}, not ${input.currencyCode}.`,
        );
      }

      const consumedAmount = consumedAmounts.get(record.id.toString()) ?? 0;
      const availableAmount = roundMoney(Number(record.approvedAmount ?? record.amount) - consumedAmount);
      if (allocation.amount > availableAmount) {
        throw new BadRequestException(
          `${CashAdvanceModuleCode} ${record.cashAdvance.transactionNo} only has ${availableAmount.toFixed(2)} employee advance amount remaining.`,
        );
      }
    }
  }

  private getCopiedDetailAmounts(details: CopiedDetailInput[] = []) {
    const amountsByReference = new Map<string, number>();

    for (const detail of details) {
      if (isGeneratedTargetDetailRow(detail)) {
        continue;
      }

      const reference = cleanOptional(detail.cashAdvanceDetailId) ?? cleanOptional(detail.referenceId);
      if (!reference) {
        continue;
      }

      const detailId = parseCashAdvanceDetailReference(reference);
      const normalizedReference =
        detailId ??
        (/^\d+$/.test(reference)
          ? parsePositiveBigIntId(reference, 'detail referenceId').toString()
          : formatCashAdvanceReference(parseCashAdvanceReference(reference)));
      const amount = getCashAdvanceCopiedAmount(detail);
      if (amount <= 0) {
        continue;
      }

      amountsByReference.set(normalizedReference, roundMoney((amountsByReference.get(normalizedReference) ?? 0) + amount));
    }

    return [...amountsByReference].map(([reference, amount]) => ({ reference, amount }));
  }

  private async lockCashAdvanceAllocation(tx: Prisma.TransactionClient, cashAdvanceId: bigint) {
    const lockKey = (CashAdvanceAllocationLockNamespace << 32n) + cashAdvanceId;
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(${lockKey})`);
  }

  private async getConsumedAmounts(
    tx: PrismaWriteClient,
    companyId: number,
    sources: CashAdvanceSourceIdentity[],
    target: CashAdvanceCopyFromTarget,
    currentTargetId?: bigint,
  ) {
    const consumedAmounts = new Map<string, number>();
    if (sources.length === 0) {
      return consumedAmounts;
    }

    const sourceIdByReference = new Map<string, string>();
    for (const source of sources) {
      sourceIdByReference.set(source.id, source.id);
      sourceIdByReference.set(formatCashAdvanceDetailReference(source.id), source.id);
      if (source.legacyId) sourceIdByReference.set(source.legacyId, source.id);
      sourceIdByReference.set(formatCashAdvanceReference(source.transactionNo), source.id);
    }
    const references = [...sourceIdByReference.keys()];

    const [cashDetails, disbursementDetails, cashAllocations, disbursementAllocations] = await Promise.all([
      tx.cashVoucherDetail.findMany({
        where: {
          companyId,
          referenceId: { in: references },
          voucher: {
            deletedAt: null,
            referenceModule: CashAdvanceCopySourceLabel,
            status: { in: ActiveCashVoucherStatuses },
            ...(target === 'cash-voucher' && currentTargetId ? { id: { not: currentTargetId } } : {}),
          },
        },
        select: { id: true, accountTitleSnapshot: true, credit: true, debit: true, netPayableAmount: true, grossAmount: true, referenceId: true },
      }),
      tx.disbursementVoucherDetail.findMany({
        where: {
          companyId,
          referenceId: { in: references },
          voucher: {
            deletedAt: null,
            referenceModule: CashAdvanceCopySourceLabel,
            status: { in: ActiveDisbursementVoucherStatuses },
            ...(target === 'disbursement-voucher' && currentTargetId ? { id: { not: currentTargetId } } : {}),
          },
        },
        select: { id: true, accountTitleSnapshot: true, credit: true, debit: true, netPayableAmount: true, grossAmount: true, referenceId: true },
      }),
      tx.cashVoucherSourceAllocation.findMany({
        where: {
          cashAdvanceDetailId: { in: sources.map((source) => BigInt(source.id)) },
          cashVoucherDetail: {
            companyId,
            voucher: {
              deletedAt: null,
              status: { in: ActiveCashVoucherStatuses },
              ...(target === 'cash-voucher' && currentTargetId ? { id: { not: currentTargetId } } : {}),
            },
          },
        },
        select: { cashAdvanceDetailId: true, cashVoucherDetailId: true, amountApplied: true },
      }),
      tx.disbursementVoucherSourceAllocation.findMany({
        where: {
          cashAdvanceDetailId: { in: sources.map((source) => BigInt(source.id)) },
          disbursementVoucherDetail: {
            companyId,
            voucher: {
              deletedAt: null,
              status: { in: ActiveDisbursementVoucherStatuses },
              ...(target === 'disbursement-voucher' && currentTargetId ? { id: { not: currentTargetId } } : {}),
            },
          },
        },
        select: { cashAdvanceDetailId: true, disbursementVoucherDetailId: true, amountApplied: true },
      }),
    ]);

    const allocatedCashDetailIds = new Set(cashAllocations.map((allocation) => allocation.cashVoucherDetailId.toString()));
    const allocatedDisbursementDetailIds = new Set(disbursementAllocations.map((allocation) => allocation.disbursementVoucherDetailId.toString()));
    for (const allocation of [...cashAllocations, ...disbursementAllocations]) {
      const sourceId = allocation.cashAdvanceDetailId?.toString();
      if (sourceId) consumedAmounts.set(sourceId, roundMoney((consumedAmounts.get(sourceId) ?? 0) + Number(allocation.amountApplied)));
    }

    for (const detail of [
      ...cashDetails.filter((line) => !allocatedCashDetailIds.has(line.id.toString())),
      ...disbursementDetails.filter((line) => !allocatedDisbursementDetailIds.has(line.id.toString())),
    ]) {
      if (isGeneratedTargetDetailRow({ ...detail, accountTitle: detail.accountTitleSnapshot })) {
        continue;
      }

      const referenceId = cleanOptional(detail.referenceId);
      if (!referenceId) {
        continue;
      }

      const sourceId = sourceIdByReference.get(referenceId);
      if (!sourceId) {
        continue;
      }

      consumedAmounts.set(sourceId, roundMoney((consumedAmounts.get(sourceId) ?? 0) + getCashAdvanceCopiedAmount(detail)));
    }

    return consumedAmounts;
  }

  private ensureCanReadCashAdvance(user: AuthUser, companyId: number) {
    if (
      canAccessModuleAction(user, companyId, CashAdvanceModuleCode, PermissionAction.VIEW) ||
      canAccessModuleAction(user, companyId, CashAdvanceModuleCode, PermissionAction.CREATE) ||
      canAccessModuleAction(user, companyId, CashAdvanceModuleCode, PermissionAction.UPDATE)
    ) {
      return;
    }

    throw new ForbiddenException('You do not have permission to prepare employee advances.');
  }
}

function isGeneratedTargetDetailRow(detail: CopiedDetailInput): boolean {
  const generatedId = String(detail.id ?? '')
    .trim()
    .toLowerCase();
  const accountTitle = (detail.accountTitle ?? detail.accountName ?? '').trim().toLowerCase();
  const debit = Number(detail.debit || 0);
  const credit = Number(detail.credit || 0);

  if (generatedId.startsWith('auto-')) {
    return true;
  }

  if (
    accountTitle === 'cash on hand' ||
    accountTitle === 'cash in bank' ||
    accountTitle.startsWith('cash in bank - ') ||
    accountTitle === 'check cashvoucher clearing' ||
    accountTitle === 'check disbursement clearing' ||
    accountTitle === 'online payment clearing'
  ) {
    return true;
  }

  return credit > 0 && debit <= 0;
}

function getCashAdvanceCopiedAmount(detail: CopiedDetailInput) {
  const netPayableAmount = getCopiedDetailPayableAmount(detail);
  return netPayableAmount > 0 ? netPayableAmount : getCopiedDetailAmount(detail);
}

export function formatCashAdvanceReference(transactionNo: string) {
  return `${CashAdvanceModuleCode}:${transactionNo.trim()}`;
}

function formatCashAdvanceDetailReference(id: string) {
  return `${CashAdvanceModuleCode}-DETAIL:${id}`;
}

function parseCashAdvanceDetailReference(reference: string) {
  const match = /^CA-DETAIL:(\d+)$/i.exec(reference);
  return match ? parsePositiveBigIntId(match[1], 'detail referenceId').toString() : null;
}

function parseCashAdvanceReference(reference: string) {
  const separatorIndex = reference.indexOf(':');
  const prefix = separatorIndex >= 0 ? reference.slice(0, separatorIndex).trim().toUpperCase() : '';
  const transactionNo = separatorIndex >= 0 ? reference.slice(separatorIndex + 1).trim() : '';

  if (prefix !== CashAdvanceModuleCode || !transactionNo) {
    throw new BadRequestException('Employee Advance detail Reference No must use CA:<transactionNo>.');
  }

  return transactionNo;
}
