import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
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
import { parsePaymentVoucherLineSource, type PaymentVoucherLineSourceInput } from '../../cash-voucher/payment-voucher-source';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import type { CashAdvanceCopyFromTarget } from './dto/get-cash-advance-copy-from-candidates-query.dto';
import { GetCashAdvanceCopyFromCandidatesQueryDto } from './dto/get-cash-advance-copy-from-candidates-query.dto';
import { writeAuditEvent } from '../../../../common/utils/audit-trail.util';
import {
  CashAdvanceDuplicateReleaseErrorCode,
  type CashAdvanceDuplicateReleaseConflict,
  type CashAdvanceExistingRelease,
  type CashAdvanceReleaseConfirmationDto,
  type PendingCashAdvanceReleaseConfirmation,
} from './dto/cash-advance-release-confirmation.dto';

export const CashAdvanceCopySourceLabel = 'Employee Advance';
export const CashAdvanceReimbursementCopySourceLabel = 'Cash Advance Reimbursement';

const CashAdvanceModuleCode = 'CA';
// Messages name the document in words ("Cash Advance CA000002"), not by module code.
const CashAdvanceDisplayName = 'Cash Advance';
const CashAdvanceAllocationLockNamespace = 7094n;
const ActiveCashVoucherStatuses = [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED];
const ActiveDisbursementVoucherStatuses = [DisbursementVoucherStatus.DRAFT, DisbursementVoucherStatus.FOR_APPROVAL, DisbursementVoucherStatus.POSTED];
const CopyableCashAdvanceStatuses: CashAdvanceStatus[] = [CashAdvanceStatus.POSTED];

type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;

type CopiedDetailInput = PaymentVoucherLineSourceInput & {
  accountName?: string | null;
  accountTitle?: string | null;
  amount?: number | Prisma.Decimal;
  credit?: number | Prisma.Decimal;
  debit?: number | Prisma.Decimal;
  netPayableAmount?: number | Prisma.Decimal;
  grossAmount?: number | Prisma.Decimal;
  id?: string | bigint | null;
};

type ValidateCopiedDetailsInput = {
  branchUnitId: number | null;
  companyId: number;
  currencyCode: string;
  currentTargetId?: bigint;
  details?: CopiedDetailInput[];
  partyCode: string;
  partyId?: bigint | null;
  target: CashAdvanceCopyFromTarget;
  releaseConfirmation?: CashAdvanceReleaseConfirmationDto;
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
    const where: Prisma.CashAdvanceWhereInput = {
      companyId,
      deletedAt: null,
      status: { in: CopyableCashAdvanceStatuses },
      ...(branchUnitId ? { branchUnitId } : {}),
      ...(partyId
        ? { partyId }
        : partyCode
          ? { partyCodeSnapshot: { equals: partyCode, mode: 'insensitive' as const } }
          : partyName
            ? { partyNameSnapshot: { equals: partyName, mode: 'insensitive' as const } }
            : {}),
      ...(search
        ? {
            OR: [
              { transactionNo: { contains: search, mode: 'insensitive' as const } },
              { partyCodeSnapshot: { contains: search, mode: 'insensitive' as const } },
              { partyNameSnapshot: { contains: search, mode: 'insensitive' as const } },
              { particulars: { contains: search, mode: 'insensitive' as const } },
              { remarks: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    // Page over advances that still have a releasable amount, so used ones never push available ones off the page.
    const matches = await this.prisma.cashAdvance.findMany({
      where,
      select: { id: true, amount: true, approvedAmount: true, cancelledReleaseAmount: true },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    });
    const consumedAmounts = await this.getConsumedAmounts(
      this.prisma,
      companyId,
      matches.map((record) => record.id),
      query.target,
    );
    const availableIds = matches
      .filter((record) => {
        const amount = roundMoney(Number(record.approvedAmount ?? record.amount));
        return amount - Number(record.cancelledReleaseAmount ?? 0) - (consumedAmounts.get(record.id.toString()) ?? 0) > 0.004;
      })
      .map((record) => record.id);
    const total = availableIds.length;
    const pageIds = availableIds.slice(skip, skip + limit);
    const records = await this.prisma.cashAdvance.findMany({
      where: { id: { in: pageIds } },
      include: { disbursementAccount: true, disbursementType: true },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    });
    const existingReleases = await this.findExistingReleases(
      this.prisma,
      companyId,
      records.map((record) => ({ cashAdvance: record })),
      query.target,
    );

    const candidates = records
      .map((record) => {
        const consumedAmount = consumedAmounts.get(record.id.toString()) ?? 0;
        const amount = roundMoney(Number(record.approvedAmount ?? record.amount));
        // A cancelled remainder is no longer releasable (same rule as settlement linkDocument).
        const availableAmount = roundMoney(Math.max(0, amount - Number(record.cancelledReleaseAmount ?? 0) - consumedAmount));
        const header = record;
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
              accountCode: record.accountCodeSnapshot || record.disbursementAccount?.accountCode || null,
              accountTitle: record.accountTitleSnapshot || record.disbursementAccount?.accountTitle || null,
              disbursementTypeId: record.disbursementTypeId?.toString() ?? null,
              disbursementType: record.disbursementType?.name ?? record.disbursementTypeSnapshot ?? null,
              amount,
              consumptionAmount: availableAmount,
              grossAmount: availableAmount,
              id: record.id.toString(),
              lineNumber: 1,
              particulars: cleanOptional(record.particulars) || cleanOptional(header.remarks),
              referenceNo: sourceReference,
              responsibilityCenter: record.responsibilityCenterSnapshot ?? null,
            },
          ],
          existingReleaseCount: existingReleases.get(header.transactionNo)?.length ?? 0,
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

  async validateCopiedDetails(tx: Prisma.TransactionClient, input: ValidateCopiedDetailsInput): Promise<PendingCashAdvanceReleaseConfirmation[]> {
    const allocations = this.getCopiedDetailAmounts(input.details);
    if (allocations.length === 0) {
      return [];
    }

    if (!input.partyId && !input.partyCode) {
      throw new BadRequestException('Party is required when copying from Employee Advance.');
    }

    const sourceIds = allocations.map((allocation) => allocation.cashAdvanceId);
    for (const sourceId of sourceIds) {
      await this.lockCashAdvanceAllocation(tx, sourceId);
    }

    // One source per Cash Advance: the record itself is the allocation source.
    const records = (
      await tx.cashAdvance.findMany({
        where: { id: { in: sourceIds }, companyId: input.companyId, deletedAt: null },
        select: {
          amount: true,
          approvedAmount: true,
          cancelledReleaseAmount: true,
          branchUnitId: true,
          id: true,
          partyCodeSnapshot: true,
          partyId: true,
          status: true,
          currencyCode: true,
          transactionNo: true,
        },
      })
    ).map((advance) => ({ ...advance, cashAdvance: advance }));
    const recordsById = new Map(records.map((record) => [record.id.toString(), record] as const));
    if (allocations.some((allocation) => !recordsById.has(allocation.cashAdvanceId.toString()))) {
      throw new BadRequestException('One or more Employee Advances were not found.');
    }
    const resolvedAllocations = allocations.map((allocation) => ({ record: recordsById.get(allocation.cashAdvanceId.toString())!, amount: allocation.amount }));

    const consumedAmounts = await this.getConsumedAmounts(tx, input.companyId, sourceIds, input.target, input.currentTargetId);

    for (const allocation of resolvedAllocations) {
      const { record } = allocation;

      if (!CopyableCashAdvanceStatuses.includes(record.cashAdvance.status)) {
        throw new BadRequestException(`${CashAdvanceDisplayName} ${record.cashAdvance.transactionNo} is not available for voucher copying.`);
      }

      if (input.branchUnitId && record.branchUnitId !== input.branchUnitId) {
        throw new BadRequestException(`${CashAdvanceDisplayName} ${record.cashAdvance.transactionNo} belongs to a different branch.`);
      }

      if (
        input.partyId &&
        !records.some(
          (source) =>
            source.cashAdvance.transactionNo === record.cashAdvance.transactionNo &&
            (source.partyId === input.partyId || source.cashAdvance.partyId === input.partyId),
        )
      ) {
        throw new BadRequestException(`${CashAdvanceDisplayName} ${record.cashAdvance.transactionNo} belongs to a different party.`);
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
        throw new BadRequestException(`${CashAdvanceDisplayName} ${record.cashAdvance.transactionNo} belongs to a different party.`);
      }

      if (record.cashAdvance.currencyCode.trim().toUpperCase() !== input.currencyCode.trim().toUpperCase()) {
        throw new BadRequestException(
          `${CashAdvanceDisplayName} ${record.cashAdvance.transactionNo} uses ${record.cashAdvance.currencyCode}, not ${input.currencyCode}.`,
        );
      }

      const consumedAmount = consumedAmounts.get(record.id.toString()) ?? 0;
      // A cancelled remainder is no longer releasable (same rule as settlement linkDocument).
      const availableAmount = roundMoney(
        Math.max(0, Number(record.approvedAmount ?? record.amount) - Number(record.cancelledReleaseAmount ?? 0) - consumedAmount),
      );
      if (allocation.amount > availableAmount) {
        throw new BadRequestException(
          `${CashAdvanceDisplayName} ${record.cashAdvance.transactionNo} only has ${availableAmount.toFixed(2)} employee advance amount remaining.`,
        );
      }
    }

    return this.assertNotDuplicateRelease(tx, input, records, resolvedAllocations);
  }

  /**
   * Blocks a second fund release for the same approved Cash Advance unless the user explicitly
   * confirms it is an intentional installment. Over-release is still rejected separately by the
   * remaining-amount check above.
   */
  private async assertNotDuplicateRelease(
    tx: Prisma.TransactionClient,
    input: ValidateCopiedDetailsInput,
    records: Array<{ id: bigint; cashAdvance: { id: bigint; transactionNo: string } }>,
    allocations: Array<{ record: { id: bigint; cashAdvance: { id: bigint; transactionNo: string } }; amount: number }>,
  ): Promise<PendingCashAdvanceReleaseConfirmation[]> {
    const advances = new Map<string, { id: bigint; transactionNo: string; requestedAmount: number }>();
    for (const { record, amount } of allocations) {
      const key = record.cashAdvance.transactionNo;
      const current = advances.get(key) ?? { id: record.cashAdvance.id, transactionNo: record.cashAdvance.transactionNo, requestedAmount: 0 };
      advances.set(key, { ...current, requestedAmount: roundMoney(current.requestedAmount + amount) });
    }
    if (!advances.size) return [];

    const existingByAdvance = await this.findExistingReleases(tx, input.companyId, records, input.target, input.currentTargetId);
    const currentVoucher = input.target === 'cash-voucher' ? { cashVoucherId: input.currentTargetId } : { disbursementVoucherId: input.currentTargetId };
    const alreadyConfirmed = input.currentTargetId
      ? new Set(
          (
            await tx.cashAdvanceReleaseConfirmation.findMany({
              where: { ...currentVoucher, cashAdvance: { transactionNo: { in: [...advances.keys()] } } },
              select: { cashAdvance: { select: { transactionNo: true } } },
            })
          ).map((confirmation) => confirmation.cashAdvance.transactionNo),
        )
      : new Set<string>();

    const today = manilaDate(new Date());
    const conflicts: CashAdvanceDuplicateReleaseConflict[] = [];
    const pending: PendingCashAdvanceReleaseConfirmation[] = [];
    const acknowledged = new Set((input.releaseConfirmation?.acknowledgedDocumentIds ?? []).map((id) => id.trim().toUpperCase()));
    const reason = input.releaseConfirmation?.reason?.trim() ?? '';

    for (const [key, advance] of advances) {
      const existing = existingByAdvance.get(key) ?? [];
      if (!existing.length || alreadyConfirmed.has(key)) continue;
      const matchesAcknowledged = existing.length === acknowledged.size && existing.every((release) => acknowledged.has(release.key));
      if (reason.length >= 10 && matchesAcknowledged) {
        pending.push({ companyId: input.companyId, cashAdvanceId: advance.id, transactionNo: advance.transactionNo, reason, existing });
        continue;
      }
      conflicts.push({
        cashAdvanceId: advance.id.toString(),
        transactionNo: advance.transactionNo,
        requestedAmount: advance.requestedAmount,
        // Same amount on an unposted release, or one prepared today, is most likely an accidental repeat.
        likelyDuplicate: existing.some(
          (release) =>
            Math.abs(release.amount - advance.requestedAmount) < 0.005 && (release.status !== 'POSTED' || manilaDate(new Date(release.createdAt)) === today),
        ),
        existing,
      });
    }

    if (conflicts.length) {
      const first = conflicts[0];
      throw new ConflictException({
        statusCode: 409,
        code: CashAdvanceDuplicateReleaseErrorCode,
        message: `${CashAdvanceDisplayName} ${first.transactionNo} already has ${first.existing.length} release document${first.existing.length === 1 ? '' : 's'} (${first.existing
          .map((release) => `${release.transactionNo} ${release.status}`)
          .join(', ')}). Confirm this is an intentional installment release and give a reason.`,
        cashAdvances: conflicts,
      });
    }
    return pending;
  }

  /** Records confirmed installment releases once the voucher ID exists, with a Cash Advance audit event. */
  async recordReleaseConfirmations(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    confirmations: PendingCashAdvanceReleaseConfirmation[],
    documentType: 'CV' | 'DV',
    documentId: bigint,
    documentNo: string,
  ) {
    for (const confirmation of confirmations) {
      const existingDocuments = confirmation.existing as unknown as Prisma.InputJsonArray;
      await tx.cashAdvanceReleaseConfirmation.upsert({
        where:
          documentType === 'CV'
            ? { cashVoucherId_cashAdvanceId: { cashVoucherId: documentId, cashAdvanceId: confirmation.cashAdvanceId } }
            : { disbursementVoucherId_cashAdvanceId: { disbursementVoucherId: documentId, cashAdvanceId: confirmation.cashAdvanceId } },
        create: {
          companyId: confirmation.companyId,
          cashAdvanceId: confirmation.cashAdvanceId,
          ...(documentType === 'CV' ? { cashVoucherId: documentId } : { disbursementVoucherId: documentId }),
          reason: confirmation.reason,
          existingDocuments,
          confirmedByUserId: user.id ? Number(user.id) : null,
        },
        update: { reason: confirmation.reason, existingDocuments, confirmedByUserId: user.id ? Number(user.id) : null, confirmedAt: new Date() },
      });
      await writeAuditEvent(tx, {
        user,
        companyId: confirmation.companyId,
        entityType: 'CashAdvance',
        entityId: confirmation.cashAdvanceId,
        action: 'INSTALLMENT_RELEASE_CONFIRMED',
        module: 'Cash Advance',
        referenceNo: confirmation.transactionNo,
        description: `Installment release ${documentType} ${documentNo} confirmed for ${CashAdvanceModuleCode} ${confirmation.transactionNo}: ${confirmation.reason}`,
        details: {
          documentType,
          documentId: documentId.toString(),
          documentNo,
          reason: confirmation.reason,
          existingDocuments: confirmation.existing.map((release) => `${release.type} ${release.transactionNo} (${release.status})`).join(', '),
        },
      });
    }
  }

  /** Active (draft, for-approval, posted) CV/DV release documents per Cash Advance header, excluding the voucher being saved. */
  private async findExistingReleases(
    tx: PrismaWriteClient,
    companyId: number,
    records: Array<{ cashAdvance: { transactionNo: string } }>,
    target: CashAdvanceCopyFromTarget,
    currentTargetId?: bigint,
  ) {
    // Headers are keyed by transaction number (unique per company); every row of the header counts, not only the copied rows.
    const headerNos = [...new Set(records.map((record) => record.cashAdvance.transactionNo))];
    const headers = headerNos.length
      ? await tx.cashAdvance.findMany({
          where: { companyId, deletedAt: null, transactionNo: { in: headerNos } },
          select: { id: true, transactionNo: true },
        })
      : [];
    const headerByAdvanceId = new Map<string, string>();
    for (const advance of headers) {
      headerByAdvanceId.set(advance.id.toString(), advance.transactionNo);
    }
    const advanceIds = headers.map((advance) => advance.id);
    const result = new Map<string, CashAdvanceExistingRelease[]>();
    if (!advanceIds.length) return result;

    const detailSelect = { id: true, netPayableAmount: true, cashAdvanceId: true } as const;
    const detailWhere = { cashAdvanceId: { in: advanceIds } };
    const [cashVouchers, disbursementVouchers] = await Promise.all([
      tx.cashVoucher.findMany({
        where: {
          companyId,
          deletedAt: null,
          status: { in: ActiveCashVoucherStatuses },
          ...(target === 'cash-voucher' && currentTargetId ? { id: { not: currentTargetId } } : {}),
          details: { some: detailWhere },
        },
        select: {
          id: true,
          transactionNo: true,
          status: true,
          documentDate: true,
          createdAt: true,
          details: { where: detailWhere, select: detailSelect },
        },
      }),
      tx.disbursementVoucher.findMany({
        where: {
          companyId,
          deletedAt: null,
          status: { in: ActiveDisbursementVoucherStatuses },
          ...(target === 'disbursement-voucher' && currentTargetId ? { id: { not: currentTargetId } } : {}),
          details: { some: detailWhere },
        },
        select: {
          id: true,
          transactionNo: true,
          status: true,
          documentDate: true,
          createdAt: true,
          details: { where: detailWhere, select: detailSelect },
        },
      }),
    ]);

    const vouchers = [
      ...cashVouchers.map((voucher) => ({ type: 'CV' as const, voucher })),
      ...disbursementVouchers.map((voucher) => ({ type: 'DV' as const, voucher })),
    ];
    for (const { type, voucher } of vouchers) {
      const amountsByHeader = new Map<string, number>();
      for (const detail of voucher.details) {
        const header = detail.cashAdvanceId ? headerByAdvanceId.get(detail.cashAdvanceId.toString()) : undefined;
        if (header) amountsByHeader.set(header, roundMoney((amountsByHeader.get(header) ?? 0) + Number(detail.netPayableAmount)));
      }
      for (const [header, amount] of amountsByHeader) {
        const key = `${type}:${voucher.id.toString()}`;
        result.set(header, [
          ...(result.get(header) ?? []),
          {
            type,
            documentId: voucher.id.toString(),
            key,
            transactionNo: voucher.transactionNo,
            status: voucher.status,
            amount,
            documentDate: toDateValue(voucher.documentDate),
            createdAt: voucher.createdAt.toISOString(),
          },
        ]);
      }
    }
    return result;
  }

  /** Amount each copied release line takes from its Cash Advance (the line's cashAdvanceId). */
  private getCopiedDetailAmounts(details: CopiedDetailInput[] = []) {
    const amounts = new Map<string, { cashAdvanceId: bigint; amount: number }>();
    for (const detail of details) {
      const cashAdvanceId = parsePaymentVoucherLineSource(detail).cashAdvanceId;
      if (!cashAdvanceId) continue;
      const amount = getCashAdvanceCopiedAmount(detail);
      if (amount <= 0) continue;
      const current = amounts.get(cashAdvanceId.toString()) ?? { cashAdvanceId, amount: 0 };
      amounts.set(cashAdvanceId.toString(), { cashAdvanceId, amount: roundMoney(current.amount + amount) });
    }
    return [...amounts.values()];
  }

  private async lockCashAdvanceAllocation(tx: Prisma.TransactionClient, cashAdvanceId: bigint) {
    const lockKey = (CashAdvanceAllocationLockNamespace << 32n) + cashAdvanceId;
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(${lockKey})`);
  }

  /** Amount active CV/DV release lines already take from each Cash Advance (their cashAdvanceId), excluding the voucher being saved. */
  private async getConsumedAmounts(tx: PrismaWriteClient, companyId: number, sourceIds: bigint[], target: CashAdvanceCopyFromTarget, currentTargetId?: bigint) {
    const consumedAmounts = new Map<string, number>();
    if (sourceIds.length === 0) {
      return consumedAmounts;
    }

    const [cashLinkedLines, disbursementLinkedLines] = await Promise.all([
      tx.cashVoucherDetail.findMany({
        where: {
          companyId,
          cashAdvanceId: { in: sourceIds },
          voucher: {
            deletedAt: null,
            status: { in: ActiveCashVoucherStatuses },
            ...(target === 'cash-voucher' && currentTargetId ? { id: { not: currentTargetId } } : {}),
          },
        },
        select: { cashAdvanceId: true, netPayableAmount: true },
      }),
      tx.disbursementVoucherDetail.findMany({
        where: {
          companyId,
          cashAdvanceId: { in: sourceIds },
          voucher: {
            deletedAt: null,
            status: { in: ActiveDisbursementVoucherStatuses },
            ...(target === 'disbursement-voucher' && currentTargetId ? { id: { not: currentTargetId } } : {}),
          },
        },
        select: { cashAdvanceId: true, netPayableAmount: true },
      }),
    ]);

    for (const line of [...cashLinkedLines, ...disbursementLinkedLines]) {
      const sourceId = line.cashAdvanceId?.toString();
      if (sourceId) consumedAmounts.set(sourceId, roundMoney((consumedAmounts.get(sourceId) ?? 0) + Number(line.netPayableAmount)));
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

function getCashAdvanceCopiedAmount(detail: CopiedDetailInput) {
  const netPayableAmount = getCopiedDetailPayableAmount(detail);
  return netPayableAmount > 0 ? netPayableAmount : getCopiedDetailAmount(detail);
}

export function formatCashAdvanceReference(transactionNo: string) {
  return `${CashAdvanceModuleCode}:${transactionNo.trim()}`;
}

function manilaDate(value: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(value);
}
