import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  CashAdvanceLiquidationStatus as L,
  CashAdvanceSettlementDocumentPurpose as Purpose,
  CashAdvanceStatus,
  CashVoucherStatus,
  ChartAccountType,
  DisbursementVoucherStatus,
  PartyType,
  Prisma,
} from '#gr8neo/prisma/books';
import { AccessScopeLevel } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { getActiveCompanyId, hasReservedRoleAccess } from '../../../common/utils/module-access.util';
import { canAccessModuleAction, ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { writeAuditEvent } from '../../../common/utils/audit-trail.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  CancelCashAdvanceReleaseDto,
  CashAdvanceLiquidationTransitionDto,
  CreateCashAdvanceLiquidationDto,
  LinkCashAdvanceDocumentDto,
} from './dto/cash-advance-liquidation.dto';
import { calculateCashAdvanceSettlement, calculateLiquidationNet, calculateLiquidationPosting } from './cash-advance-settlement.util';
import { CashAdvanceCopySourceLabel, CashAdvanceReimbursementCopySourceLabel, formatCashAdvanceReference } from './copy-from/cash-advance-copy-source.service';
import { GetCashAdvanceSettlementCandidatesQueryDto } from './dto/cash-advance-settlement-candidates.dto';

const money = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value).toDecimalPlaces(2);
const zero = () => money(0);
const labelRequestStatus = (status: string) =>
  status
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/(^| )\w/g, (letter) => letter.toUpperCase());
const positive = (value: string) => {
  const amount = money(value);
  if (!amount.gt(0)) throw new BadRequestException('Amount must be greater than zero.');
  return amount;
};

type Tx = BooksPrismaService['persistence'] | Prisma.TransactionClient;

@Injectable()
export class CashAdvanceSettlementService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private async access(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'CA', action, 'You do not have permission for this Cash Advance action.');
    return companyId;
  }

  private async advance(tx: Tx, companyId: number, id: string, user: AuthUser) {
    const advance = await tx.cashAdvance.findFirst({
      where: { companyId, id: parsePositiveBigIntId(id), deletedAt: null },
      include: {
        party: { select: { userId: true, employeeAdvanceAccountId: true, employeePayableAccountId: true, partyTypes: true } },
        details: { select: { partyId: true } },
      },
    });
    if (!advance) throw new NotFoundException('Cash Advance not found.');
    if (
      !hasReservedRoleAccess(user, companyId) &&
      user.accessScope === AccessScopeLevel.BRANCH &&
      advance.branchUnitId &&
      !user.userModules?.byBranch?.some((branch) => branch.branchUnitId === advance.branchUnitId)
    )
      throw new ForbiddenException('You do not have access to this branch.');
    return advance;
  }

  private async locked<T>(
    user: AuthUser,
    companyId: number,
    id: string,
    task: (tx: Tx, advance: Awaited<ReturnType<CashAdvanceSettlementService['advance']>>) => Promise<T>,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const advance = await this.advance(tx, companyId, id, user);
        await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(7095::int, ${advance.id}::int)`);
        return task(tx, advance);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  private async audit(tx: Tx, user: AuthUser, advanceId: bigint, companyId: number, action: string, metadata: Prisma.InputJsonObject) {
    await writeAuditEvent('auditLog' in tx ? tx : this.core, {
      user,
      companyId,
      entityType: 'CashAdvance',
      entityId: advanceId,
      action,
      module: 'Cash Advance',
      referenceNo: '',
      description: typeof (metadata as any)?.description === 'string' ? (metadata as any).description : action,
      details: metadata as Record<string, any>,
    });
  }

  private async documents(tx: Tx, advanceId: bigint, companyId: number) {
    const links = await tx.cashAdvanceSettlementDocument.findMany({ where: { cashAdvanceId: advanceId, companyId }, orderBy: { id: 'asc' } });
    return Promise.all(
      links.map(async (link) => {
        const doc =
          link.documentType === 'CV'
            ? await tx.cashVoucher.findFirst({
                where: { id: link.documentId, companyId, deletedAt: null },
                select: { transactionNo: true, status: true, amount: true, partyId: true, branchUnitId: true },
              })
            : link.documentType === 'DV'
              ? await tx.disbursementVoucher.findFirst({
                  where: { id: link.documentId, companyId, deletedAt: null },
                  select: { transactionNo: true, status: true, amount: true, partyId: true, branchUnitId: true },
                })
              : link.documentType === 'CR'
                ? await tx.collectionReceipt.findFirst({
                    where: { id: link.documentId, companyId, deletedAt: null },
                    select: { transactionNo: true, status: true, grossAmount: true, partyId: true, branchUnitId: true },
                  })
                : link.documentType === 'OR'
                  ? await tx.officialReceipt.findFirst({
                      where: { id: link.documentId, companyId, deletedAt: null },
                      select: { transactionNo: true, status: true, grossAmount: true, partyId: true, branchUnitId: true },
                    })
                  : await tx.acknowledgementReceipt.findFirst({
                      where: { id: link.documentId, companyId, deletedAt: null },
                      select: { transactionNo: true, status: true, grossAmount: true, partyId: true, branchUnitId: true },
                    });
        const journal = await tx.journalEntryHeader.findFirst({
          where: { companyId, referenceType: link.documentType, referenceId: link.documentId },
          include: { details: true },
        });
        const amount = doc ? ('amount' in doc ? doc.amount : doc.grossAmount) : zero();
        const effective = Boolean(
          doc &&
          doc.status === 'POSTED' &&
          journal &&
          journal.details.length >= 2 &&
          money(journal.totalDebit).eq(amount) &&
          money(journal.totalCredit).eq(amount) &&
          journal.status === 'Posted',
        );
        return {
          id: link.id.toString(),
          type: link.documentType,
          documentId: link.documentId.toString(),
          number: doc?.transactionNo ?? null,
          purpose: link.purpose,
          amount: money(amount),
          status: doc?.status ?? 'MISSING',
          effective,
          journal,
        };
      }),
    );
  }

  private async state(tx: Tx, advance: Awaited<ReturnType<CashAdvanceSettlementService['advance']>>) {
    const batches = await tx.cashAdvanceLiquidationBatch.findMany({
      where: { cashAdvanceId: advance.id, companyId: advance.companyId },
      include: { lines: { orderBy: { lineNumber: 'asc' } } },
      orderBy: { id: 'asc' },
    });
    const documents = await this.documents(tx, advance.id, advance.companyId);
    const sourceDetails = await tx.cashAdvanceDetail.findMany({ where: { cashAdvanceId: advance.id, companyId: advance.companyId }, select: { id: true } });
    const references = [
      advance.id.toString(),
      advance.transactionNo,
      formatCashAdvanceReference(advance.transactionNo),
      ...sourceDetails.map((detail) => detail.id.toString()),
      ...sourceDetails.map((detail) => `CA-DETAIL:${detail.id}`),
    ];
    const sourceWhere = {
      companyId: advance.companyId,
      deletedAt: null,
      referenceModule: CashAdvanceCopySourceLabel,
      details: {
        some: {
          OR: [{ referenceId: { in: references } }, { sourceAllocations: { some: { cashAdvanceDetailId: { in: sourceDetails.map((detail) => detail.id) } } } }],
        },
      },
    };
    const [pendingCashVoucher, pendingDisbursementVoucher, postedCashVouchers, postedDisbursementVouchers] = await Promise.all([
      tx.cashVoucher.findFirst({ where: { ...sourceWhere, status: { in: [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL] } }, select: { id: true } }),
      tx.disbursementVoucher.findFirst({
        where: { ...sourceWhere, status: { in: [DisbursementVoucherStatus.DRAFT, DisbursementVoucherStatus.FOR_APPROVAL] } },
        select: { id: true },
      }),
      tx.cashVoucher.findMany({ where: { ...sourceWhere, status: CashVoucherStatus.POSTED }, include: { details: { include: { sourceAllocations: true } } } }),
      tx.disbursementVoucher.findMany({
        where: { ...sourceWhere, status: DisbursementVoucherStatus.POSTED },
        include: { details: { include: { sourceAllocations: true } } },
      }),
    ]);
    const pendingReleaseVoucher = Boolean(pendingCashVoucher || pendingDisbursementVoucher);
    const linkedDocumentKeys = new Set(documents.map((document) => `${document.type}:${document.documentId}`));
    const sourceIds = new Set(sourceDetails.map((detail) => detail.id.toString()));
    // Copy From is the release link; count only this CA's allocation in a combined voucher.
    for (const { type, voucher } of [
      ...postedCashVouchers.map((voucher) => ({ type: 'CV' as const, voucher })),
      ...postedDisbursementVouchers.map((voucher) => ({ type: 'DV' as const, voucher })),
    ]) {
      const key = `${type}:${voucher.id}`;
      if (linkedDocumentKeys.has(key)) continue;
      const amount = voucher.details.reduce((sum, line) => {
        if (line.sourceAllocations.length) {
          return sum.plus(
            line.sourceAllocations
              .filter((allocation) => allocation.cashAdvanceDetailId && sourceIds.has(allocation.cashAdvanceDetailId.toString()))
              .reduce((total, allocation) => total.plus(allocation.amountApplied), zero()),
          );
        }
        return line.referenceId && references.includes(line.referenceId) && money(line.debit).gt(0) ? sum.plus(line.debit) : sum;
      }, zero());
      const journal = await tx.journalEntryHeader.findFirst({
        where: { companyId: advance.companyId, referenceType: type, referenceId: voucher.id },
        include: { details: true },
      });
      const advanceAccountId = advance.disbursementAccountId ?? advance.party?.employeeAdvanceAccountId;
      const advanceDebit =
        journal?.details.filter((line) => line.accountId === advanceAccountId).reduce((sum, line) => sum.plus(line.debit).minus(line.credit), zero()) ?? zero();
      if (
        !amount.gt(0) ||
        !journal ||
        journal.status !== 'Posted' ||
        !money(journal.totalDebit).eq(voucher.amount) ||
        !money(journal.totalCredit).eq(voucher.amount) ||
        advanceDebit.lt(amount)
      )
        continue;
      documents.push({
        id: key,
        type,
        documentId: voucher.id.toString(),
        number: voucher.transactionNo,
        purpose: Purpose.ADVANCE_RELEASE,
        amount,
        status: voucher.status,
        effective: true,
        journal,
      });
      linkedDocumentKeys.add(key);
    }
    const unlinkedPostedSources = [
      ...postedCashVouchers.map((voucher) => `CV:${voucher.id}`),
      ...postedDisbursementVouchers.map((voucher) => `DV:${voucher.id}`),
    ].filter((key) => !linkedDocumentKeys.has(key));
    const liquidationJournals = await tx.journalEntryHeader.findMany({
      where: { companyId: advance.companyId, referenceType: 'CAL', referenceId: { in: batches.map((batch) => batch.id) } },
      select: { referenceId: true, status: true },
    });
    const postedJournalIds = new Set(liquidationJournals.filter((journal) => journal.status === 'Posted').map((journal) => journal.referenceId.toString()));
    const total = (purpose: Purpose) => documents.filter((d) => d.purpose === purpose && d.effective).reduce((sum, d) => sum.plus(d.amount), zero());
    const released = total(Purpose.ADVANCE_RELEASE);
    const refunded = total(Purpose.REFUND);
    const reimbursed = total(Purpose.REIMBURSEMENT);
    let liquidated = calculateLiquidationNet(batches.filter((b) => b.status === L.POSTED && postedJournalIds.has(b.id.toString())).flatMap((b) => b.lines));
    let finalPosted = batches.some((b) => b.status === L.POSTED && b.isFinal && postedJournalIds.has(b.id.toString()));
    // The document workflow records expenses in JVs copied from the posted release vouchers.
    const releases = documents.filter((document) => document.purpose === Purpose.ADVANCE_RELEASE && document.effective);
    if (!batches.some((batch) => !([L.REJECTED, L.REVERSED] as L[]).includes(batch.status)) && releases.length) {
      const vouchers = await tx.journalVoucher.findMany({
        where: {
          companyId: advance.companyId,
          branchUnitId: advance.branchUnitId!,
          status: 'POSTED',
          currencyCode: advance.currencyCode,
          exchangeRate: advance.exchangeRate,
          OR: releases.map((release) => (release.type === 'CV' ? { cvId: BigInt(release.documentId) } : { dvId: BigInt(release.documentId) })),
        },
      });
      const completed = new Set<string>();
      let clearedTotal = zero();
      let payableTotal = zero();
      for (const voucher of vouchers) {
        const release = releases.find((document) => `${document.type}:${document.documentId}` === (voucher.cvId ? `CV:${voucher.cvId}` : `DV:${voucher.dvId}`));
        // A combined voucher cannot attribute a JV adjustment to one CA reliably.
        if (!release || (release.journal && !money(release.journal.totalDebit).eq(release.amount))) continue;
        const journal = await tx.journalEntryHeader.findFirst({
          where: { companyId: advance.companyId, referenceType: 'JV', referenceId: voucher.id, status: 'Posted' },
          include: { details: true },
        });
        if (!journal || journal.status !== 'Posted' || !money(journal.totalDebit).gt(0) || !money(journal.totalDebit).eq(journal.totalCredit)) continue;
        const employeeLines = journal.details.filter((line) => line.partyCodeSnapshot === advance.partyCodeSnapshot);
        const advanceAccountId = advance.disbursementAccountId ?? advance.party?.employeeAdvanceAccountId;
        const advanceCleared = employeeLines
          .filter((line) => line.accountId === advanceAccountId)
          .reduce((sum, line) => sum.plus(line.credit).minus(line.debit), zero());
        const payable = employeeLines
          .filter((line) => line.accountId === advance.party?.employeePayableAccountId)
          .reduce((sum, line) => sum.plus(line.credit).minus(line.debit), zero());
        if (advanceCleared.lt(0) || payable.lt(0) || !advanceCleared.plus(payable).gt(0)) continue;
        liquidated = liquidated.plus(advanceCleared).plus(payable);
        clearedTotal = clearedTotal.plus(advanceCleared);
        payableTotal = payableTotal.plus(payable);
        completed.add(voucher.cvId ? `CV:${voucher.cvId}` : `DV:${voucher.dvId}`);
      }
      finalPosted =
        clearedTotal.lte(released) &&
        (payableTotal.eq(0) || clearedTotal.eq(released)) &&
        released.plus(advance.cancelledReleaseAmount).eq(advance.amount) &&
        releases.every((release) => completed.has(`${release.type}:${release.documentId}`));
    }
    const finalPending = batches.some((b) => b.isFinal && !([L.REVERSED, L.REJECTED, L.POSTED] as L[]).includes(b.status));
    const pendingBatches = batches.some((b) => !([L.REJECTED, L.REVERSED, L.POSTED] as L[]).includes(b.status));
    const calculated = calculateCashAdvanceSettlement({ released, liquidated, refunded, reimbursed, finalPosted });
    const advanceBalance = calculated.advanceOutstanding;
    const payableBalance = calculated.reimbursementOutstanding;
    const settlementStatus = calculated.status;
    const releaseStatus = released.eq(0) ? 'Not Released' : released.gte(money(advance.amount)) ? 'Fully Released' : 'Partially Released';
    const commitmentComplete = released.plus(advance.cancelledReleaseAmount).eq(advance.amount);
    const pendingDocuments = documents.some((d) => !d.effective && !['CANCELLED', 'DISAPPROVED'].includes(d.status));
    const canClose =
      finalPosted &&
      !finalPending &&
      !pendingBatches &&
      !pendingReleaseVoucher &&
      unlinkedPostedSources.length === 0 &&
      commitmentComplete &&
      settlementStatus === 'Settled' &&
      !pendingDocuments;
    const hasPostedLiquidation = liquidated.gt(0);
    const liquidationProgress = finalPosted
      ? canClose
        ? 'Fully Liquidated'
        : 'For Settlement'
      : hasPostedLiquidation
        ? 'Partially Liquidated'
        : released.gt(0)
          ? 'For Liquidation'
          : 'Not Started';
    return {
      batches,
      documents,
      released,
      refunded,
      reimbursed,
      liquidated,
      finalPosted,
      finalPending,
      advanceBalance,
      payableBalance,
      settlementStatus,
      releaseStatus,
      liquidationProgress,
      commitmentComplete,
      pendingReleaseVoucher,
      unlinkedPostedSources,
      canClose,
    };
  }

  async findSettlementCandidates(user: AuthUser, query: GetCashAdvanceSettlementCandidatesQueryDto) {
    const companyId = await this.access(user, PermissionAction.VIEW);
    const advances = await this.prisma.cashAdvance.findMany({
      where: { companyId, deletedAt: null, status: CashAdvanceStatus.POSTED, ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}) },
      select: { id: true },
      orderBy: { id: 'desc' },
    });
    const records: Array<{
      id: string;
      transactionNo: string;
      documentDate: string;
      branchUnitId: number | null;
      partyId: string | null;
      partyCode: string;
      partyName: string;
      currency: string;
      exchangeRate: number;
      availableAmount: number;
      accountCode: string;
      accountTitle: string;
      purpose: 'REFUND' | 'REIMBURSEMENT';
    }> = [];
    for (const row of advances) {
      const advance = await this.advance(this.prisma, companyId, row.id.toString(), user);
      if (
        !advance.partyId ||
        !advance.party?.partyTypes.includes(PartyType.EMPLOYEE) ||
        advance.details.length !== 1 ||
        advance.details[0].partyId !== advance.partyId
      )
        continue;
      const state = await this.state(this.prisma, advance);
      const amount = query.purpose === 'REFUND' ? state.advanceBalance : state.payableBalance;
      if (
        !state.finalPosted ||
        !amount.gt(0) ||
        state.documents.some((document) => document.purpose === query.purpose && !['CANCELLED', 'DISAPPROVED'].includes(document.status) && !document.effective)
      )
        continue;
      const payableAccountId =
        query.purpose === 'REIMBURSEMENT'
          ? ((
              await this.prisma.cashAdvanceLiquidationBatch.findFirst({
                where: { cashAdvanceId: advance.id, companyId, status: L.POSTED, payableAccountId: { not: null } },
                orderBy: { id: 'desc' },
                select: { payableAccountId: true },
              })
            )?.payableAccountId ?? advance.party?.employeePayableAccountId)
          : null;
      const accountId = query.purpose === 'REFUND' ? (advance.disbursementAccountId ?? advance.party?.employeeAdvanceAccountId) : payableAccountId;
      if (!accountId) continue;
      const account = await this.prisma.chartAccount.findFirst({
        where: { id: accountId, companyId, deletedAt: null },
        select: { accountCode: true, accountTitle: true },
      });
      if (!account) continue;
      records.push({
        id: advance.id.toString(),
        transactionNo: advance.transactionNo,
        documentDate: advance.documentDate.toISOString().slice(0, 10),
        branchUnitId: advance.branchUnitId,
        partyId: advance.partyId?.toString() ?? null,
        partyCode: advance.partyCodeSnapshot,
        partyName: advance.partyNameSnapshot,
        currency: advance.currencyCode,
        exchangeRate: Number(advance.exchangeRate),
        availableAmount: amount.toNumber(),
        accountCode: account.accountCode,
        accountTitle: account.accountTitle,
        purpose: query.purpose,
      });
    }
    return { records };
  }

  async reserveCopiedSettlement(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    input: { advanceId: bigint; documentType: 'CV' | 'DV' | 'AR' | 'CR' | 'OR'; documentId: bigint; purpose: Purpose },
  ) {
    if ((input.purpose === Purpose.REFUND) !== ['AR', 'CR', 'OR'].includes(input.documentType))
      throw new BadRequestException('Refunds require AR, CR or OR; reimbursements require CV or DV.');
    const companyId = getActiveCompanyId(user);
    const advance = await this.advance(tx, companyId, input.advanceId.toString(), user);
    if (['AR', 'CR', 'OR'].includes(input.documentType)) await this.lockAdvanceForSettlement(tx, advance.id);
    if (
      advance.status !== CashAdvanceStatus.POSTED ||
      !advance.partyId ||
      !advance.party?.partyTypes.includes(PartyType.EMPLOYEE) ||
      advance.details.length !== 1 ||
      advance.details[0].partyId !== advance.partyId
    )
      throw new BadRequestException('Cash Advance must be approved and identify one employee for settlement.');
    const state = await this.state(tx, advance);
    if (!state.finalPosted) throw new BadRequestException('Post final Cash Advance liquidation before settlement.');
    const existing = await tx.cashAdvanceSettlementDocument.findUnique({
      where: { documentType_documentId: { documentType: input.documentType, documentId: input.documentId } },
    });
    if (existing && (existing.cashAdvanceId !== advance.id || existing.purpose !== input.purpose))
      throw new BadRequestException('Document is already linked to a different Cash Advance settlement.');
    if (!existing) ensureModuleAction(user, companyId, 'CA', PermissionAction.VIEW, 'You do not have permission to copy from this Cash Advance.');
    if (existing && (state.advanceBalance.lt(0) || state.payableBalance.lt(0)))
      throw new BadRequestException('Settlement document exceeds the remaining Cash Advance balance.');
    const document =
      input.documentType === 'CV'
        ? await tx.cashVoucher.findFirst({ where: { id: input.documentId, companyId, deletedAt: null } })
        : input.documentType === 'DV'
          ? await tx.disbursementVoucher.findFirst({ where: { id: input.documentId, companyId, deletedAt: null } })
          : input.documentType === 'CR'
            ? await tx.collectionReceipt.findFirst({ where: { id: input.documentId, companyId, deletedAt: null } })
            : input.documentType === 'OR'
              ? await tx.officialReceipt.findFirst({ where: { id: input.documentId, companyId, deletedAt: null } })
              : await tx.acknowledgementReceipt.findFirst({ where: { id: input.documentId, companyId, deletedAt: null } });
    if (
      !document ||
      document.branchUnitId !== advance.branchUnitId ||
      document.partyId !== advance.partyId ||
      document.currencyCode !== advance.currencyCode ||
      !money(document.exchangeRate).eq(advance.exchangeRate)
    )
      throw new BadRequestException('Settlement document must match the Cash Advance branch, employee, currency and exchange rate.');
    if (['AR', 'CR', 'OR'].includes(input.documentType)) {
      if (!('referenceNo' in document) || document.referenceNo?.trim() !== advance.transactionNo)
        throw new BadRequestException('Refund receipt must reference this Cash Advance number.');
    } else if (
      !('referenceModule' in document) ||
      document.referenceModule !== CashAdvanceReimbursementCopySourceLabel ||
      !document.voucherReferenceNoSnapshot?.includes(advance.transactionNo)
    ) {
      throw new BadRequestException('Reimbursement voucher must use Cash Advance Reimbursement Copy From.');
    }
    const amount = money('amount' in document ? document.amount : document.grossAmount);
    if (!amount.gt(0)) throw new BadRequestException('Settlement amount must be positive.');
    const journal = await tx.journalEntryHeader.findFirst({
      where: { companyId, referenceType: input.documentType, referenceId: input.documentId },
      include: { details: true },
    });
    const payableAccountId =
      input.purpose === Purpose.REIMBURSEMENT
        ? ((
            await tx.cashAdvanceLiquidationBatch.findFirst({
              where: { cashAdvanceId: advance.id, companyId, status: L.POSTED, payableAccountId: { not: null } },
              orderBy: { id: 'desc' },
              select: { payableAccountId: true },
            })
          )?.payableAccountId ?? advance.party?.employeePayableAccountId)
        : null;
    const accountId = input.purpose === Purpose.REFUND ? (advance.disbursementAccountId ?? advance.party?.employeeAdvanceAccountId) : payableAccountId;
    const accountTotal =
      journal?.details
        .filter((line) => line.accountId === accountId)
        .reduce((sum, line) => sum.plus(input.purpose === Purpose.REFUND ? line.credit : line.debit), zero()) ?? zero();
    if (!accountId || !journal || !accountTotal.eq(amount) || !money(journal.totalDebit).eq(amount) || !money(journal.totalCredit).eq(amount))
      throw new BadRequestException('Settlement journal must post the full amount to the employee advance or payable account.');
    if (['AR', 'CR', 'OR'].includes(input.documentType)) {
      const debits = journal.details.filter((line) => money(line.debit).gt(0));
      const cashAccounts = await tx.chartAccount.count({
        where: {
          id: { in: debits.map((line) => line.accountId!).filter(Boolean) },
          companyId,
          accountType: ChartAccountType.ASSET,
          isPostingAccount: true,
          deletedAt: null,
        },
      });
      if (!debits.length || cashAccounts !== debits.length) throw new BadRequestException('Refund receipt must debit a posting cash or bank asset account.');
    } else {
      const creditAccountId = 'creditAccountId' in document ? document.creditAccountId : null;
      const cashCredit = journal.details.filter((line) => line.accountId === creditAccountId).reduce((sum, line) => sum.plus(line.credit), zero());
      if (!creditAccountId || !cashCredit.eq(amount))
        throw new BadRequestException('Reimbursement voucher must credit its cash or bank account for the full payment.');
    }
    if (!existing) {
      const outstanding = input.purpose === Purpose.REFUND ? state.advanceBalance : state.payableBalance;
      if (amount.gt(outstanding)) throw new BadRequestException('Settlement document exceeds the remaining Cash Advance balance.');
      if (state.documents.some((row) => row.purpose === input.purpose && !row.effective && !['CANCELLED', 'DISAPPROVED'].includes(row.status)))
        throw new BadRequestException('Another settlement document is pending for this Cash Advance.');
      await tx.cashAdvanceSettlementDocument.create({
        data: { cashAdvanceId: advance.id, companyId, documentType: input.documentType, documentId: input.documentId, purpose: input.purpose },
      });
    }
  }

  async lockAdvanceForSettlement(tx: Prisma.TransactionClient, advanceId: bigint) {
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(7095::int, ${advanceId}::int)`);
  }

  async summary(user: AuthUser, id: string) {
    const companyId = await this.access(user, PermissionAction.VIEW);
    const advance = await this.advance(this.prisma, companyId, id, user);
    const state = await this.state(this.prisma, advance);
    const needsReconciliation = advance.status === CashAdvanceStatus.CLOSED && !state.canClose;
    const financialStatus = needsReconciliation
      ? 'Reconciliation Required'
      : advance.status === CashAdvanceStatus.CLOSED
        ? 'Closed'
        : advance.status === CashAdvanceStatus.CANCELLED
          ? 'Cancelled'
          : state.canClose
            ? 'Liquidated'
            : 'Open';
    const requestStatus =
      advance.status === CashAdvanceStatus.POSTED || advance.status === CashAdvanceStatus.CLOSED
        ? 'Approved'
        : advance.status === CashAdvanceStatus.DISAPPROVED
          ? 'Rejected'
          : advance.status === CashAdvanceStatus.DRAFT && advance.returnedForCorrectionAt
            ? 'Returned for Correction'
            : labelRequestStatus(advance.status);
    const displayStatus = needsReconciliation
      ? 'Reconciliation Required'
      : advance.status === CashAdvanceStatus.CLOSED
        ? 'Closed'
        : advance.status !== CashAdvanceStatus.POSTED
          ? requestStatus
          : state.finalPosted
            ? state.settlementStatus
            : state.releaseStatus === 'Not Released'
              ? 'For Release'
              : state.releaseStatus;
    const can = (action: PermissionAction) => canAccessModuleAction(user, companyId, 'CA', action);
    return {
      currencyCode: advance.currencyCode,
      classificationWarning:
        !advance.partyId ||
        !advance.party?.partyTypes.includes(PartyType.EMPLOYEE) ||
        advance.details.length !== 1 ||
        advance.details[0]?.partyId !== advance.partyId
          ? 'This legacy multi-employee or unmatched CA cannot be liquidated as a single employee advance.'
          : null,
      historicalWarning: state.unlinkedPostedSources.length
        ? `Posted source vouchers need CA linkage: ${state.unlinkedPostedSources.join(', ')}. Review their payment and journal evidence before linking.`
        : null,
      requestStatus,
      releaseStatus: state.releaseStatus,
      liquidationProgress: state.liquidationProgress,
      financialStatus,
      settlementStatus: state.settlementStatus,
      outcome: !state.finalPosted
        ? null
        : state.liquidated.eq(state.released)
          ? 'Exact'
          : state.liquidated.gt(state.released)
            ? 'For Reimbursement'
            : 'For Refund',
      lifecycle: advance.status === CashAdvanceStatus.CLOSED && !needsReconciliation ? 'Closed' : 'Open',
      displayStatus,
      needsReconciliation,
      overdue: Boolean(advance.liquidationDueDate && advance.liquidationDueDate < new Date() && !state.canClose),
      amounts: {
        requested: money(advance.amount).toFixed(2),
        approved: advance.status === CashAdvanceStatus.POSTED || advance.status === CashAdvanceStatus.CLOSED ? money(advance.amount).toFixed(2) : '0.00',
        released: state.released.toFixed(2),
        liquidated: state.liquidated.toFixed(2),
        refunded: state.refunded.toFixed(2),
        reimbursed: state.reimbursed.toFixed(2),
        advanceOutstanding: state.advanceBalance.toFixed(2),
        reimbursementOutstanding: state.payableBalance.toFixed(2),
        releaseCancelled: money(advance.cancelledReleaseAmount).toFixed(2),
      },
      canClose: state.canClose,
      permissions: {
        canCreate: can(PermissionAction.CREATE),
        canUpdate: can(PermissionAction.UPDATE),
        canCancel: can(PermissionAction.CANCEL),
        canCreateCv: canAccessModuleAction(user, companyId, 'CV', PermissionAction.CREATE),
        canCreateDv: canAccessModuleAction(user, companyId, 'DV', PermissionAction.CREATE),
        canCreateAr: canAccessModuleAction(user, companyId, 'AR', PermissionAction.CREATE),
        canCreateCr: canAccessModuleAction(user, companyId, 'CR', PermissionAction.CREATE),
        canCreateOr: canAccessModuleAction(user, companyId, 'OR', PermissionAction.CREATE),
      },
      batches: state.batches.map((b) => ({
        id: b.id.toString(),
        status: b.status,
        isFinal: b.isFinal,
        remarks: b.remarks,
        canApprove: can(PermissionAction.UPDATE) && (b.createdByUserId !== user.id || hasReservedRoleAccess(user, companyId)),
        amount: calculateLiquidationNet(b.lines).toFixed(2),
        lines: b.lines.map((l) => ({
          id: l.id.toString(),
          accountId: l.accountId.toString(),
          amount: money(l.amount).toFixed(2),
          entrySide: l.entrySide,
          particulars: l.particulars,
          evidenceRef: l.evidenceRef,
        })),
      })),
      documents: state.documents.map((d) => ({
        id: d.id,
        type: d.type,
        documentId: d.documentId,
        number: d.number,
        purpose: d.purpose,
        amount: d.amount.toFixed(2),
        status: d.status,
        effective: d.effective,
      })),
    };
  }

  async createBatch(user: AuthUser, id: string, dto: CreateCashAdvanceLiquidationDto) {
    const companyId = await this.access(user, PermissionAction.CREATE);
    return this.locked(user, companyId, id, async (tx, advance) => {
      if (advance.status !== CashAdvanceStatus.POSTED) throw new BadRequestException('Approve the Cash Advance before liquidation.');
      if (advance.details.length !== 1 || advance.details[0].partyId !== advance.partyId)
        throw new BadRequestException('This CA must identify exactly one employee for liquidation.');
      if (!advance.branchUnitId) throw new BadRequestException('Set a branch on this Cash Advance before liquidation.');
      if (!advance.partyId || !advance.party?.partyTypes.includes(PartyType.EMPLOYEE)) throw new BadRequestException('An employee party is required.');
      const state = await this.state(tx, advance);
      if (state.batches.some((b) => b.isFinal && !([L.REVERSED, L.REJECTED] as L[]).includes(b.status)))
        throw new BadRequestException('A final liquidation already exists.');
      if (dto.isFinal && !state.commitmentComplete) throw new BadRequestException('Complete or cancel the remaining release before final liquidation.');
      if (!dto.lines?.length) throw new BadRequestException('Add at least one liquidation line.');
      if (dto.lines.some((line) => !line.evidenceRef?.trim())) throw new BadRequestException('Each liquidation line requires an evidence reference.');
      const evidenceRefs = dto.lines.map((line) => line.evidenceRef!.trim().toLowerCase());
      if (
        new Set(evidenceRefs).size !== evidenceRefs.length ||
        state.batches
          .filter((b) => !([L.REJECTED, L.REVERSED] as L[]).includes(b.status))
          .some((b) => b.lines.some((line) => line.evidenceRef && evidenceRefs.includes(line.evidenceRef.trim().toLowerCase())))
      )
        throw new BadRequestException('Expense evidence is already used in this Cash Advance.');
      const ids = dto.lines.map((line) => parsePositiveBigIntId(line.accountId, 'accountId'));
      const accounts = await tx.chartAccount.findMany({ where: { id: { in: ids }, companyId, isPostingAccount: true, deletedAt: null } });
      if (accounts.length !== new Set(ids.map(String)).size) throw new BadRequestException('Select valid posting accounts in this company.');
      const accountById = new Map(accounts.map((account) => [account.id.toString(), account]));
      if (
        dto.lines.some((line, index) => {
          const accountType = accountById.get(ids[index].toString())?.accountType;
          return line.entrySide === 'CREDIT'
            ? accountType !== ChartAccountType.LIABILITY
            : accountType !== ChartAccountType.EXPENSE && accountType !== ChartAccountType.ASSET;
        })
      )
        throw new BadRequestException('Debit expense, asset or input-tax accounts; credit only withholding or tax liabilities.');
      const advanceAccountId = advance.disbursementAccountId ?? advance.party.employeeAdvanceAccountId;
      if (!advanceAccountId) throw new BadRequestException('Configure the employee advance account.');
      if (ids.some((accountId) => accountId === advanceAccountId || accountId === advance.party?.employeePayableAccountId))
        throw new BadRequestException('Liquidation lines cannot post to employee advance or payable accounts.');
      const amounts = dto.lines.map((line) => positive(line.amount));
      const amount = amounts.reduce((sum, value, index) => (dto.lines[index].entrySide === 'CREDIT' ? sum.minus(value) : sum.plus(value)), zero());
      if (!amount.gt(0)) throw new BadRequestException('Liquidation debits must exceed tax or withholding credits.');
      const releasedAvailable = state.released.minus(state.refunded).minus(state.liquidated.lt(state.released) ? state.liquidated : state.released);
      if (!dto.isFinal && amount.gt(releasedAvailable)) throw new BadRequestException('Interim liquidation cannot exceed released funds.');
      const payableAccountId = advance.party.employeePayableAccountId;
      if (amount.gt(releasedAvailable) && !payableAccountId) throw new BadRequestException('Configure the employee payable account for excess expenses.');
      const batch = await tx.cashAdvanceLiquidationBatch.create({
        data: {
          cashAdvanceId: advance.id,
          companyId,
          branchUnitId: advance.branchUnitId,
          isFinal: dto.isFinal,
          remarks: dto.remarks,
          payableAccountId,
          createdByUserId: user.id,
          lines: {
            create: dto.lines.map((line, index) => ({
              lineNumber: index + 1,
              accountId: ids[index],
              amount: amounts[index],
              entrySide: line.entrySide ?? 'DEBIT',
              particulars: line.particulars,
              evidenceRef: line.evidenceRef,
            })),
          },
        },
      });
      await this.audit(tx, user, advance.id, companyId, 'LIQUIDATION_DRAFT_CREATED', { batchId: batch.id.toString(), isFinal: dto.isFinal });
      return { id: batch.id.toString(), status: batch.status };
    });
  }

  async updateBatch(user: AuthUser, id: string, batchId: string, dto: CreateCashAdvanceLiquidationDto) {
    const companyId = await this.access(user, PermissionAction.UPDATE);
    return this.locked(user, companyId, id, async (tx, advance) => {
      const current = await tx.cashAdvanceLiquidationBatch.findFirst({ where: { id: parsePositiveBigIntId(batchId), cashAdvanceId: advance.id, companyId } });
      if (!current) throw new NotFoundException('Liquidation batch not found.');
      if (current.status !== L.DRAFT) throw new BadRequestException('Only draft liquidation batches can be edited.');
      if (advance.details.length !== 1 || advance.details[0].partyId !== advance.partyId)
        throw new BadRequestException('This CA must identify exactly one employee for liquidation.');
      if (advance.status !== CashAdvanceStatus.POSTED || !advance.branchUnitId) throw new BadRequestException('Cash Advance must be open and approved.');
      const state = await this.state(tx, advance);
      if (dto.isFinal && state.batches.some((batch) => batch.id !== current.id && batch.isFinal && !([L.REVERSED, L.REJECTED] as L[]).includes(batch.status)))
        throw new BadRequestException('A final liquidation already exists.');
      if (dto.isFinal && !state.commitmentComplete) throw new BadRequestException('Complete or cancel the release before final liquidation.');
      if (!dto.lines?.length || dto.lines.some((line) => !line.evidenceRef?.trim()))
        throw new BadRequestException('Each liquidation line requires an amount and evidence reference.');
      const evidenceRefs = dto.lines.map((line) => line.evidenceRef!.trim().toLowerCase());
      if (
        new Set(evidenceRefs).size !== evidenceRefs.length ||
        state.batches
          .filter((batch) => batch.id !== current.id && !([L.REJECTED, L.REVERSED] as L[]).includes(batch.status))
          .some((batch) => batch.lines.some((line) => line.evidenceRef && evidenceRefs.includes(line.evidenceRef.trim().toLowerCase())))
      )
        throw new BadRequestException('Expense evidence is already used in this Cash Advance.');
      const ids = dto.lines.map((line) => parsePositiveBigIntId(line.accountId, 'accountId'));
      const accounts = await tx.chartAccount.findMany({ where: { id: { in: ids }, companyId, isPostingAccount: true, deletedAt: null } });
      if (accounts.length !== new Set(ids.map(String)).size) throw new BadRequestException('Select valid posting accounts in this company.');
      const accountById = new Map(accounts.map((account) => [account.id.toString(), account]));
      if (
        dto.lines.some((line, index) => {
          const accountType = accountById.get(ids[index].toString())?.accountType;
          return line.entrySide === 'CREDIT'
            ? accountType !== ChartAccountType.LIABILITY
            : accountType !== ChartAccountType.EXPENSE && accountType !== ChartAccountType.ASSET;
        })
      )
        throw new BadRequestException('Debit expense, asset or input-tax accounts; credit only withholding or tax liabilities.');
      const advanceAccountId = advance.disbursementAccountId ?? advance.party?.employeeAdvanceAccountId;
      if (ids.some((accountId) => accountId === advanceAccountId || accountId === advance.party?.employeePayableAccountId))
        throw new BadRequestException('Liquidation lines cannot post to employee advance or payable accounts.');
      const amounts = dto.lines.map((line) => positive(line.amount));
      const total = amounts.reduce((sum, amount, index) => (dto.lines[index].entrySide === 'CREDIT' ? sum.minus(amount) : sum.plus(amount)), zero());
      if (!total.gt(0)) throw new BadRequestException('Liquidation debits must exceed tax or withholding credits.');
      const available = state.released.minus(state.refunded).minus(Prisma.Decimal.min(state.liquidated, state.released));
      if (!dto.isFinal && total.gt(available)) throw new BadRequestException('Interim liquidation cannot exceed released funds.');
      if (total.gt(available) && !advance.party?.employeePayableAccountId) throw new BadRequestException('Configure the employee payable account.');
      await tx.cashAdvanceLiquidationLine.deleteMany({ where: { batchId: current.id } });
      await tx.cashAdvanceLiquidationBatch.update({
        where: { id: current.id },
        data: {
          isFinal: dto.isFinal,
          remarks: dto.remarks,
          payableAccountId: advance.party?.employeePayableAccountId,
          lines: {
            create: dto.lines.map((line, index) => ({
              lineNumber: index + 1,
              accountId: ids[index],
              amount: amounts[index],
              entrySide: line.entrySide ?? 'DEBIT',
              particulars: line.particulars,
              evidenceRef: line.evidenceRef,
            })),
          },
        },
      });
      await this.audit(tx, user, advance.id, companyId, 'LIQUIDATION_DRAFT_UPDATED', { batchId: current.id.toString(), isFinal: dto.isFinal });
      return { id: current.id.toString(), status: L.DRAFT };
    });
  }

  async transition(user: AuthUser, id: string, batchId: string, dto: CashAdvanceLiquidationTransitionDto) {
    const companyId = await this.access(user, PermissionAction.UPDATE);
    return this.locked(user, companyId, id, async (tx, advance) => {
      const batch = await tx.cashAdvanceLiquidationBatch.findFirst({
        where: { id: parsePositiveBigIntId(batchId), cashAdvanceId: advance.id, companyId },
        include: { lines: true },
      });
      if (!batch) throw new NotFoundException('Liquidation batch not found.');
      const allowed: Record<L, L[]> = {
        [L.DRAFT]: [L.FOR_REVIEW],
        [L.FOR_REVIEW]: [L.FOR_APPROVAL, L.RETURNED_FOR_CORRECTION],
        [L.FOR_APPROVAL]: [L.APPROVED, L.RETURNED_FOR_CORRECTION, L.REJECTED],
        [L.RETURNED_FOR_CORRECTION]: [L.DRAFT],
        [L.APPROVED]: [L.POSTED],
        [L.POSTED]: [L.REVERSED],
        [L.REJECTED]: [],
        [L.REVERSED]: [],
      };
      if (!allowed[batch.status].includes(dto.status)) throw new BadRequestException('Invalid liquidation transition.');
      if (dto.status === L.APPROVED && batch.createdByUserId === user.id && !hasReservedRoleAccess(user, companyId))
        throw new ForbiddenException('The liquidation preparer cannot approve their own batch.');
      if (dto.status === L.POSTED || dto.status === L.REVERSED) {
        await this.post(tx, advance, batch, dto.status === L.REVERSED);
      }
      if (dto.status === L.REVERSED && advance.status === CashAdvanceStatus.CLOSED) {
        await tx.cashAdvance.update({ where: { id: advance.id }, data: { status: CashAdvanceStatus.POSTED } });
      }
      await tx.cashAdvanceLiquidationBatch.update({
        where: { id: batch.id },
        data: {
          status: dto.status,
          ...(dto.status === L.APPROVED ? { approvedByUserId: user.id } : {}),
          ...(dto.status === L.POSTED ? { postedByUserId: user.id, postedAt: new Date() } : {}),
        },
      });
      await this.audit(tx, user, advance.id, companyId, 'LIQUIDATION_STATUS_CHANGE', {
        batchId: batch.id.toString(),
        fromStatus: batch.status,
        status: dto.status,
      });
      return { id: batch.id.toString(), status: dto.status };
    });
  }

  private async post(
    tx: Tx,
    advance: Awaited<ReturnType<CashAdvanceSettlementService['advance']>>,
    batch: {
      id: bigint;
      isFinal: boolean;
      remarks: string | null;
      payableAccountId: bigint | null;
      lines: Array<{ accountId: bigint; amount: Prisma.Decimal; entrySide: string; particulars: string | null }>;
    },
    reverse: boolean,
  ) {
    const state = await this.state(tx, advance);
    if (!reverse && batch.isFinal && !state.commitmentComplete) throw new BadRequestException('Complete or cancel the release before final posting.');
    const existing = await tx.journalEntryHeader.findFirst({
      where: { companyId: advance.companyId, referenceType: reverse ? 'CALR' : 'CAL', referenceId: batch.id },
    });
    if (existing) throw new BadRequestException('Liquidation posting already exists.');
    const advanceAccountId = advance.disbursementAccountId ?? advance.party?.employeeAdvanceAccountId;
    const payableAccountId = batch.payableAccountId;
    if (!advanceAccountId) throw new BadRequestException('Configure the employee advance account.');
    const amount = calculateLiquidationNet(batch.lines);
    const posting = calculateLiquidationPosting({ amount, released: state.released, alreadyLiquidated: state.liquidated, refunded: state.refunded });
    const applied = reverse ? zero() : posting.advanceCleared;
    const payable = reverse ? zero() : posting.employeePayable;
    if (!reverse && payable.gt(0) && !payableAccountId) throw new BadRequestException('Configure the employee payable account.');
    const original = reverse
      ? await tx.journalEntryHeader.findFirst({
          where: { companyId: advance.companyId, referenceType: 'CAL', referenceId: batch.id },
          include: { details: true },
        })
      : null;
    if (reverse && !original) throw new BadRequestException('Original liquidation journal not found.');
    const entries = reverse
      ? original!.details.map((line) => ({ accountId: line.accountId!, debit: money(line.credit), credit: money(line.debit), particulars: line.particulars }))
      : [
          ...batch.lines.map((line) => ({
            accountId: line.accountId,
            debit: line.entrySide === 'CREDIT' ? zero() : money(line.amount),
            credit: line.entrySide === 'CREDIT' ? money(line.amount) : zero(),
            particulars: line.particulars?.trim() || batch.remarks?.trim() || advance.remarks?.trim() || 'Cash Advance liquidation',
          })),
          ...(applied.gt(0) ? [{ accountId: advanceAccountId, debit: zero(), credit: applied, particulars: 'Employee advance cleared' }] : []),
          ...(payable.gt(0) ? [{ accountId: payableAccountId!, debit: zero(), credit: payable, particulars: 'Employee reimbursement payable' }] : []),
        ];
    const accounts = await tx.chartAccount.findMany({
      where: { companyId: advance.companyId, id: { in: entries.map((e) => e.accountId) }, ...(reverse ? {} : { isPostingAccount: true, deletedAt: null }) },
    });
    const byId = new Map(accounts.map((account) => [account.id.toString(), account]));
    if (entries.some((entry) => !byId.has(entry.accountId.toString()))) throw new BadRequestException('Journal account is unavailable.');
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(7082::int, ${advance.companyId}::int)`);
    const latest = await tx.journalEntryHeader.findFirst({ where: { companyId: advance.companyId }, orderBy: { jeno: 'desc' }, select: { jeno: true } });
    const totalDebit = entries.reduce((sum, entry) => sum.plus(entry.debit), zero());
    const totalCredit = entries.reduce((sum, entry) => sum.plus(entry.credit), zero());
    if (!totalDebit.eq(totalCredit)) throw new BadRequestException('Liquidation journal does not balance.');
    await tx.journalEntryHeader.create({
      data: {
        companyId: advance.companyId,
        branchUnitId: advance.branchUnitId!,
        jeno: (latest?.jeno ?? 0n) + 1n,
        referenceType: reverse ? 'CALR' : 'CAL',
        referenceId: batch.id,
        referenceNo: advance.transactionNo,
        transactionDate: new Date(),
        currencyCode: advance.currencyCode,
        exchangeRate: advance.exchangeRate,
        status: 'Posted',
        totalDebit,
        totalCredit,
        remarks: reverse
          ? `Reversal of ${batch.remarks?.trim() || advance.remarks?.trim() || 'Cash Advance liquidation'}`
          : batch.remarks?.trim() || advance.remarks?.trim() || 'Cash Advance liquidation',
        details: {
          create: entries.map((entry, index) => ({
            lineNumber: index + 1,
            accountId: entry.accountId,
            accountCodeSnapshot: byId.get(entry.accountId.toString())!.accountCode,
            accountTitleSnapshot: byId.get(entry.accountId.toString())!.accountTitle,
            debit: entry.debit,
            credit: entry.credit,
            particulars: entry.particulars,
            partyCodeSnapshot: advance.partyCodeSnapshot,
            partyNameSnapshot: advance.partyNameSnapshot,
          })),
        },
      },
    });
  }

  async linkDocument(user: AuthUser, id: string, dto: LinkCashAdvanceDocumentDto) {
    const companyId = await this.access(user, PermissionAction.UPDATE);
    return this.locked(user, companyId, id, async (tx, advance) => {
      if (advance.status !== CashAdvanceStatus.POSTED) throw new BadRequestException('Cash Advance must be approved.');
      if (!advance.partyId || !advance.party?.partyTypes.includes(PartyType.EMPLOYEE)) throw new BadRequestException('Cash Advance must identify an employee.');
      if (advance.details.length !== 1 || advance.details[0].partyId !== advance.partyId)
        throw new BadRequestException('This CA must identify exactly one employee for settlement.');
      if ((dto.purpose === Purpose.REFUND) !== (['AR', 'CR', 'OR'] as string[]).includes(dto.documentType))
        throw new BadRequestException('Refunds require AR, CR or OR; releases and reimbursements require CV or DV.');
      const documentId = parsePositiveBigIntId(dto.documentId);
      const exists = await tx.cashAdvanceSettlementDocument.findUnique({ where: { documentType_documentId: { documentType: dto.documentType, documentId } } });
      if (exists) throw new BadRequestException('Document is already linked to a Cash Advance.');
      const doc =
        dto.documentType === 'CV'
          ? await tx.cashVoucher.findFirst({ where: { id: documentId, companyId, deletedAt: null } })
          : dto.documentType === 'DV'
            ? await tx.disbursementVoucher.findFirst({ where: { id: documentId, companyId, deletedAt: null } })
            : dto.documentType === 'CR'
              ? await tx.collectionReceipt.findFirst({ where: { id: documentId, companyId, deletedAt: null } })
              : dto.documentType === 'OR'
                ? await tx.officialReceipt.findFirst({ where: { id: documentId, companyId, deletedAt: null } })
                : await tx.acknowledgementReceipt.findFirst({ where: { id: documentId, companyId, deletedAt: null } });
      if (!doc || doc.branchUnitId !== advance.branchUnitId || doc.partyId !== advance.partyId || doc.currencyCode !== advance.currencyCode)
        throw new BadRequestException('Document company, branch, employee and currency must match this Cash Advance.');
      if (!new Prisma.Decimal(doc.exchangeRate).eq(advance.exchangeRate))
        throw new BadRequestException('Settlement document exchange rate must match this Cash Advance.');
      if (['AR', 'CR', 'OR'].includes(dto.documentType)) {
        if (!('referenceNo' in doc) || doc.referenceNo?.trim().toLowerCase() !== advance.transactionNo.toLowerCase())
          throw new BadRequestException('Refund receipt reference number must be the Cash Advance number.');
      } else if (
        !('voucherReferenceNoSnapshot' in doc) ||
        !doc.voucherReferenceNoSnapshot?.toLowerCase().includes(advance.transactionNo.toLowerCase()) ||
        (dto.purpose === Purpose.ADVANCE_RELEASE && doc.referenceModule !== CashAdvanceCopySourceLabel)
      ) {
        throw new BadRequestException('Voucher must reference this Cash Advance; releases must use Employee Advance Copy From.');
      }
      if (doc.status !== 'POSTED') throw new BadRequestException('Post the document before linking it to the Cash Advance.');
      const amount = money('amount' in doc ? doc.amount : doc.grossAmount);
      if (!amount.gt(0)) throw new BadRequestException('Document amount must be positive.');
      const journal = await tx.journalEntryHeader.findFirst({
        where: { companyId, referenceType: dto.documentType, referenceId: documentId },
        include: { details: true },
      });
      const advanceAccount = advance.disbursementAccountId ?? advance.party?.employeeAdvanceAccountId;
      const payableAccount =
        (
          await tx.cashAdvanceLiquidationBatch.findFirst({
            where: { cashAdvanceId: advance.id, companyId, status: L.POSTED, payableAccountId: { not: null } },
            orderBy: { id: 'desc' },
            select: { payableAccountId: true },
          })
        )?.payableAccountId ?? advance.party?.employeePayableAccountId;
      const requiredAccount = dto.purpose === Purpose.REIMBURSEMENT ? payableAccount : advanceAccount;
      const requiredSide = dto.purpose === Purpose.ADVANCE_RELEASE ? 'debit' : 'credit';
      const actualSide = dto.purpose === Purpose.REIMBURSEMENT ? 'debit' : requiredSide;
      const accountTotal =
        journal?.details
          .filter((line) => line.accountId === requiredAccount)
          .reduce((sum, line) => sum.plus(actualSide === 'debit' ? line.debit : line.credit), zero()) ?? zero();
      if (
        !requiredAccount ||
        !journal ||
        journal.status !== 'Posted' ||
        !accountTotal.eq(amount) ||
        !money(journal.totalDebit).eq(amount) ||
        !money(journal.totalCredit).eq(amount)
      )
        throw new BadRequestException('Document journal must post the full amount to the configured employee advance or payable account.');
      if ('creditAccountId' in doc) {
        const cashCredit = journal.details.filter((line) => line.accountId === doc.creditAccountId).reduce((sum, line) => sum.plus(line.credit), zero());
        if (!doc.creditAccountId || !cashCredit.eq(amount))
          throw new BadRequestException('Voucher must credit its configured cash or bank account for the full payment.');
      } else {
        const debitLines = journal.details.filter((line) => money(line.debit).gt(0));
        const debitAccounts = await tx.chartAccount.findMany({
          where: {
            id: { in: debitLines.map((line) => line.accountId!).filter(Boolean) },
            companyId,
            accountType: ChartAccountType.ASSET,
            isPostingAccount: true,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (debitLines.length === 0 || debitAccounts.length !== debitLines.length)
          throw new BadRequestException('Refund receipt must debit a posting cash or bank asset account.');
      }
      const state = await this.state(tx, advance);
      const limit =
        dto.purpose === Purpose.ADVANCE_RELEASE
          ? money(advance.amount).minus(advance.cancelledReleaseAmount).minus(state.released)
          : dto.purpose === Purpose.REFUND
            ? Prisma.Decimal.max(zero(), state.advanceBalance)
            : Prisma.Decimal.max(zero(), state.payableBalance);
      if (amount.gt(limit)) throw new BadRequestException('Document exceeds the remaining Cash Advance balance.');
      if (dto.purpose !== Purpose.ADVANCE_RELEASE && !state.finalPosted) throw new BadRequestException('Post final liquidation before settlement.');
      await tx.cashAdvanceSettlementDocument.create({
        data: { cashAdvanceId: advance.id, companyId, documentType: dto.documentType, documentId, purpose: dto.purpose },
      });
      await this.audit(tx, user, advance.id, companyId, 'SETTLEMENT_DOCUMENT_LINKED', {
        documentType: dto.documentType,
        documentId: documentId.toString(),
        purpose: dto.purpose,
      });
      return { documentType: dto.documentType, documentId: documentId.toString(), purpose: dto.purpose };
    });
  }

  async cancelRemainder(user: AuthUser, id: string, dto: CancelCashAdvanceReleaseDto) {
    const companyId = await this.access(user, PermissionAction.CANCEL);
    return this.locked(user, companyId, id, async (tx, advance) => {
      if (advance.status !== CashAdvanceStatus.POSTED) throw new BadRequestException('Only open approved Cash Advances can cancel a release remainder.');
      const state = await this.state(tx, advance);
      if (state.pendingReleaseVoucher) throw new BadRequestException('Cancel or finish pending release vouchers first.');
      const amount = positive(dto.amount);
      if (amount.gt(money(advance.amount).minus(state.released).minus(advance.cancelledReleaseAmount)))
        throw new BadRequestException('Cancelled amount exceeds unreleased commitment.');
      await tx.cashAdvance.update({ where: { id: advance.id }, data: { cancelledReleaseAmount: { increment: amount } } });
      await this.audit(tx, user, advance.id, companyId, 'RELEASE_REMAINDER_CANCELLED', { amount: amount.toFixed(2) });
      return { cancelledReleaseAmount: money(advance.cancelledReleaseAmount).plus(amount).toFixed(2) };
    });
  }

  async close(user: AuthUser, id: string) {
    const companyId = await this.access(user, PermissionAction.UPDATE);
    return this.locked(user, companyId, id, async (tx, advance) => {
      if (advance.status === CashAdvanceStatus.CLOSED) throw new BadRequestException('Cash Advance is already closed.');
      const state = await this.state(tx, advance);
      if (!state.canClose) throw new BadRequestException('Final posting, release commitment and settlement must reconcile before closure.');
      await tx.cashAdvance.update({ where: { id: advance.id }, data: { status: CashAdvanceStatus.CLOSED } });
      await this.audit(tx, user, advance.id, companyId, 'CLOSED', { settlementStatus: state.settlementStatus });
      return { status: 'CLOSED' };
    });
  }

  async reopenForReconciliation(user: AuthUser, id: string) {
    const companyId = await this.access(user, PermissionAction.UPDATE);
    return this.locked(user, companyId, id, async (tx, advance) => {
      if (advance.status !== CashAdvanceStatus.CLOSED) throw new BadRequestException('Cash Advance is not closed.');
      const state = await this.state(tx, advance);
      if (state.canClose) throw new BadRequestException('Cash Advance still reconciles; no reopening is needed.');
      await tx.cashAdvance.update({ where: { id: advance.id }, data: { status: CashAdvanceStatus.POSTED } });
      await this.audit(tx, user, advance.id, companyId, 'REOPENED_FOR_RECONCILIATION', {});
      return { status: 'POSTED' };
    });
  }
}
