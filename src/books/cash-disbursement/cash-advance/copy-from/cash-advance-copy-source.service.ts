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
    const existingReleases = await this.findExistingReleases(this.prisma, companyId, records, query.target);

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
    if (cleanOptional(input.referenceModule) !== CashAdvanceCopySourceLabel) {
      return [];
    }

    const allocations = this.getCopiedDetailAmounts(input.details);
    if (allocations.length === 0) {
      return [];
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
        cashAdvance: { select: { id: true, status: true, currencyCode: true, transactionNo: true, partyId: true, partyCodeSnapshot: true } },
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

    return this.assertNotDuplicateRelease(tx, input, records, [...resolvedAllocations.values()]);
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
    const currentType = input.target === 'cash-voucher' ? 'CV' : 'DV';
    const alreadyConfirmed = input.currentTargetId
      ? new Set(
          (
            await tx.cashAdvanceReleaseConfirmation.findMany({
              where: { documentType: currentType, documentId: input.currentTargetId, cashAdvance: { transactionNo: { in: [...advances.keys()] } } },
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
        message: `${CashAdvanceModuleCode} ${first.transactionNo} already has ${first.existing.length} release document${first.existing.length === 1 ? '' : 's'} (${first.existing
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
        where: { documentType_documentId_cashAdvanceId: { documentType, documentId, cashAdvanceId: confirmation.cashAdvanceId } },
        create: {
          companyId: confirmation.companyId,
          cashAdvanceId: confirmation.cashAdvanceId,
          documentType,
          documentId,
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
    const headerDetails = headerNos.length
      ? await tx.cashAdvanceDetail.findMany({
          where: { companyId, cashAdvance: { deletedAt: null, transactionNo: { in: headerNos } } },
          select: { id: true, cashAdvance: { select: { transactionNo: true } } },
        })
      : [];
    const headerByReference = new Map<string, string>();
    const headerByDetailId = new Map<string, string>();
    for (const detail of headerDetails) {
      const header = detail.cashAdvance.transactionNo;
      headerByDetailId.set(detail.id.toString(), header);
      headerByReference.set(detail.id.toString(), header);
      headerByReference.set(formatCashAdvanceDetailReference(detail.id.toString()), header);
      headerByReference.set(formatCashAdvanceReference(detail.cashAdvance.transactionNo), header);
    }
    const references = [...headerByReference.keys()];
    const detailIds = headerDetails.map((detail) => detail.id);
    const result = new Map<string, CashAdvanceExistingRelease[]>();
    if (!detailIds.length) return result;

    const detailSelect = {
      id: true,
      referenceId: true,
      accountTitleSnapshot: true,
      debit: true,
      credit: true,
      grossAmount: true,
      netPayableAmount: true,
      sourceAllocations: { where: { cashAdvanceDetailId: { in: detailIds } }, select: { cashAdvanceDetailId: true, amountApplied: true } },
    } as const;
    const detailWhere = {
      OR: [{ sourceAllocations: { some: { cashAdvanceDetailId: { in: detailIds } } } }, { referenceId: { in: references } }],
    };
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
          referenceModule: true,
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
          referenceModule: true,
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
        if (detail.sourceAllocations.length) {
          for (const allocation of detail.sourceAllocations) {
            const header = allocation.cashAdvanceDetailId ? headerByDetailId.get(allocation.cashAdvanceDetailId.toString()) : undefined;
            if (header) amountsByHeader.set(header, roundMoney((amountsByHeader.get(header) ?? 0) + Number(allocation.amountApplied)));
          }
          continue;
        }
        // Legacy rows without allocations count only on Employee Advance vouchers, like the consumed-amount check.
        if (voucher.referenceModule !== CashAdvanceCopySourceLabel) continue;
        if (isGeneratedTargetDetailRow({ ...detail, accountTitle: detail.accountTitleSnapshot })) continue;
        const header = detail.referenceId ? headerByReference.get(detail.referenceId.trim()) : undefined;
        if (header) amountsByHeader.set(header, roundMoney((amountsByHeader.get(header) ?? 0) + getCashAdvanceCopiedAmount(detail)));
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

function manilaDate(value: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(value);
}
