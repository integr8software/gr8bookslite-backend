import { journalVoucherSourceDetails } from '../../general-journal/journal-voucher/utils/journal-voucher-details.util';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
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
import { CancelCashAdvanceReleaseDto, LinkCashAdvanceDocumentDto } from './dto/cash-advance-liquidation.dto';
import { calculateCashAdvanceSettlement } from './utils/cash-advance-settlement.util';
import { GetCashAdvanceSettlementCandidatesQueryDto, type CashAdvanceProcessSourceDto } from './dto/cash-advance-settlement-candidates.dto';
import { getJournalVoucherTotals } from '../../general-journal/journal-voucher/utils/journal-voucher-totals.util';
import { CashAdvanceSettingsService } from './settings/cash-advance-settings.service';
import { calculateCashAdvanceDueAt, normalizeCashAdvanceTermUnit, toDueDateOnly } from './utils/cash-advance-due-date.util';
import type { CashAdvanceAccountingDocumentDto, CashAdvanceAccountingEntriesResponseDto } from './dto/cash-advance-accounting-entries.dto';
import {
  DisbursementVoucherCheckReleaseSelect,
  getDisbursementVoucherCheckReleaseState,
} from '../disbursement-voucher/utils/disbursement-voucher-check-status.util';
import { isCashVoucherReleased } from '../cash-voucher/utils/cash-voucher-cash-release.util';

const money = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value).toDecimalPlaces(2);
const zero = () => money(0);
/** Cash Advance Type name captured on the CA, used when the Type record was deleted. */
const snapshotTypeName = (snapshot: Prisma.JsonValue | null) =>
  snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) && typeof snapshot.name === 'string' ? snapshot.name : undefined;
const reimbursementPostingMessage = (partyName: string) =>
  `The posted Journal Voucher credits less than the reimbursement due to ${partyName}. Reconcile the employee payable before reimbursing.`;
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
type ReleaseReference = { type: string; documentId: string; number: string | null };

const journalReleaseFilters = (releases: ReleaseReference[]): Prisma.JournalVoucherWhereInput[] =>
  releases.flatMap((release) => [
    release.type === 'CV' ? { cvId: BigInt(release.documentId) } : { dvId: BigInt(release.documentId) },
    ...(release.number ? [{ details: { some: { source: release.type, voucherNo: release.number } } }] : []),
  ]);

const journalLinkedReleases = <T extends ReleaseReference>(
  voucher: { cvId: bigint | null; dvId: bigint | null; details?: Parameters<typeof journalVoucherSourceDetails>[0]['details'] },
  releases: T[],
): T[] => {
  const sourceNumbers = new Set(
    journalVoucherSourceDetails(voucher)
      .filter((detail) => detail.source === 'CV' || detail.source === 'DV')
      .map((detail) => `${detail.source}:${detail.voucherNo}`),
  );
  return releases.filter(
    (release) =>
      (release.type === 'CV' ? voucher.cvId === BigInt(release.documentId) : voucher.dvId === BigInt(release.documentId)) ||
      Boolean(release.number && sourceNumbers.has(`${release.type}:${release.number}`)),
  );
};

export const MissingEmployeePayableAccountMessage =
  'Configure an Employee Payable account: set an Employee Payable Disbursement Type on the employee, or an Employee Payable Account in Cash Advance Settings.';

@Injectable()
export class CashAdvanceSettlementService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly moduleSettings: CashAdvanceSettingsService,
  ) {}

  private async access(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'CA', action, 'You do not have permission for this Cash Advance action.');
    return companyId;
  }

  private findAdvance(tx: Tx, companyId: number, id: bigint) {
    return tx.cashAdvance.findFirst({
      where: { companyId, id, deletedAt: null },
      include: {
        party: {
          select: {
            userId: true,
            employeePayableDisbursementType: { select: { id: true, name: true, expenseCoaId: true } },
            partyTypes: true,
          },
        },
        disbursementType: { select: { name: true } },
        cashAdvanceType: { select: { name: true, advanceAccountId: true } },
      },
    });
  }

  /** Refunds credit the Cash Advance Type's current Advance Account, falling back to the account saved on the CA. */
  private refundAccountId(advance: { disbursementAccountId: bigint | null; cashAdvanceType?: { advanceAccountId: bigint | null } | null }) {
    return advance.cashAdvanceType?.advanceAccountId ?? advance.disbursementAccountId;
  }

  /** Accounts a refund may credit: the Type's current account, or the CA's saved account (refunds posted before the switch). */
  private refundAccountIds(advance: { disbursementAccountId: bigint | null; cashAdvanceType?: { advanceAccountId: bigint | null } | null }) {
    return [this.refundAccountId(advance), advance.disbursementAccountId].filter((id, index, ids): id is bigint => id !== null && ids.indexOf(id) === index);
  }

  private async advance(tx: Tx, companyId: number, id: string, user: AuthUser) {
    const advance = await this.findAdvance(tx, companyId, parsePositiveBigIntId(id));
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
    const links = (await tx.cashAdvanceSettlementDocument.findMany({ where: { cashAdvanceId: advanceId, companyId }, orderBy: { id: 'asc' } })).map(
      withSettlementDocumentRef,
    );
    return Promise.all(
      links.map(async (link) => {
        const disbursementVoucher =
          link.documentType === 'DV'
            ? await tx.disbursementVoucher.findFirst({
                where: { id: link.documentId, companyId, deletedAt: null },
                select: { transactionNo: true, status: true, partyId: true, branchUnitId: true, ...DisbursementVoucherCheckReleaseSelect },
              })
            : null;
        const doc =
          link.documentType === 'CV'
            ? await tx.cashVoucher.findFirst({
                where: { id: link.documentId, companyId, deletedAt: null },
                select: { transactionNo: true, documentDate: true, status: true, amount: true, partyId: true, branchUnitId: true, releasedAt: true },
              })
            : link.documentType === 'DV'
              ? disbursementVoucher
              : link.documentType === 'CR'
                ? await tx.collectionReceipt.findFirst({
                    where: { id: link.documentId, companyId, deletedAt: null },
                    select: { transactionNo: true, documentDate: true, status: true, grossAmount: true, partyId: true, branchUnitId: true },
                  })
                : link.documentType === 'OR'
                  ? await tx.officialReceipt.findFirst({
                      where: { id: link.documentId, companyId, deletedAt: null },
                      select: { transactionNo: true, documentDate: true, status: true, grossAmount: true, partyId: true, branchUnitId: true },
                    })
                  : await tx.acknowledgementReceipt.findFirst({
                      where: { id: link.documentId, companyId, deletedAt: null },
                      select: { transactionNo: true, documentDate: true, status: true, grossAmount: true, partyId: true, branchUnitId: true },
                    });
        const journal = await tx.journalEntryHeader.findFirst({
          where: { companyId, referenceType: link.documentType, referenceId: link.documentId },
          include: { details: true },
        });
        const amount = doc ? ('amount' in doc ? doc.amount : doc.grossAmount) : zero();
        // A DV that issued checks moves the Cash Advance only after every check is released (RELEASED or CLEARED);
        // a CV only after its cash is released (decision 2026-12-02).
        const checkState = disbursementVoucher ? getDisbursementVoucherCheckReleaseState(disbursementVoucher) : null;
        const cashUnreleased = Boolean(doc && 'releasedAt' in doc && !isCashVoucherReleased(doc));
        const awaitingCheckRelease = Boolean(doc?.status === 'POSTED' && ((checkState && !checkState.allReleased) || cashUnreleased));
        const effective = Boolean(
          doc &&
          doc.status === 'POSTED' &&
          !awaitingCheckRelease &&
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
          documentDate: doc?.documentDate ?? null,
          purpose: link.purpose,
          amount: money(amount),
          status: doc?.status ?? 'MISSING',
          effective,
          awaitingCheckRelease,
          journal,
        };
      }),
    );
  }

  /**
   * Employee Payable account for reimbursements: the employee's payable Disbursement Type account, else the
   * Cash Advance settings fallback account. `disbursementType` is set only when the employee's type was used.
   */
  private async employeePayableAccount(
    tx: Tx,
    advance: {
      companyId: number;
      party?: { employeePayableDisbursementType?: { id: bigint; name: string; expenseCoaId: bigint | null } | null } | null;
    },
  ) {
    const payableType = advance.party?.employeePayableDisbursementType;
    if (payableType?.expenseCoaId) return { accountId: payableType.expenseCoaId, disbursementType: payableType };
    // Company-level setting (branches cannot override it), matching the Journal Voucher lookup.
    const settings = await this.moduleSettings.getCashAdvanceSettings(advance.companyId, null, tx);
    return {
      accountId: settings.employeePayableAccountId ? BigInt(settings.employeePayableAccountId) : null,
      disbursementType: null,
    };
  }

  private async state(tx: Tx, advance: Awaited<ReturnType<CashAdvanceSettlementService['advance']>>) {
    const documents = await this.documents(tx, advance.id, advance.companyId);
    const employeeAccounts = [{ partyCode: advance.partyCodeSnapshot, accountId: advance.disbursementAccountId }];
    const isEmployeeAdvanceLine = (line: { partyCodeSnapshot: string | null; accountId: bigint | null }) =>
      employeeAccounts.some((employee) => employee.accountId === line.accountId && employee.partyCode === line.partyCodeSnapshot);
    const sourceWhere = {
      companyId: advance.companyId,
      deletedAt: null,
      details: {
        some: { cashAdvanceId: advance.id },
      },
    };
    const [pendingCashVoucher, pendingDisbursementVoucher, postedCashVouchers, postedDisbursementVouchers] = await Promise.all([
      tx.cashVoucher.findMany({
        where: { ...sourceWhere, status: { in: [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL] } },
        include: { details: true },
      }),
      tx.disbursementVoucher.findMany({
        where: { ...sourceWhere, status: { in: [DisbursementVoucherStatus.DRAFT, DisbursementVoucherStatus.FOR_APPROVAL] } },
        include: { details: true },
      }),
      tx.cashVoucher.findMany({ where: { ...sourceWhere, status: CashVoucherStatus.POSTED }, include: { details: true } }),
      tx.disbursementVoucher.findMany({
        where: { ...sourceWhere, status: DisbursementVoucherStatus.POSTED },
        include: { details: true, checkReleases: true },
      }),
    ]);
    // Posted release DVs whose checks are not all released yet, and posted release CVs whose cash is not released:
    // not a release, and not an unlinked source either.
    // Amount is this CA's share, so the release tracker can show the voucher and hold its amount back.
    const awaitingCheckReleaseDocuments: {
      type: 'CV' | 'DV';
      documentId: string;
      number: string | null;
      documentDate: Date | null;
      status: string;
      amount: Prisma.Decimal;
    }[] = [];
    const pendingReleaseDocuments = [
      ...pendingCashVoucher
        .filter((voucher) => voucher.status === CashVoucherStatus.DRAFT || voucher.status === CashVoucherStatus.FOR_APPROVAL)
        .map((voucher) => ({ type: 'CV' as const, voucher })),
      ...pendingDisbursementVoucher
        .filter((voucher) => voucher.status === DisbursementVoucherStatus.DRAFT || voucher.status === DisbursementVoucherStatus.FOR_APPROVAL)
        .map((voucher) => ({ type: 'DV' as const, voucher })),
    ];
    const pendingReleaseVoucher = pendingReleaseDocuments.length > 0;
    const linkedDocumentKeys = new Set(documents.map((document) => `${document.type}:${document.documentId}`));
    const sourceAmount = (voucher: (typeof pendingCashVoucher)[number] | (typeof pendingDisbursementVoucher)[number]) =>
      voucher.details.reduce((sum, line) => (line.cashAdvanceId === advance.id ? sum.plus(line.netPayableAmount) : sum), zero());
    // Copy From is the release link; count only this CA's allocation in a combined voucher.
    for (const { type, voucher } of [
      ...postedCashVouchers.map((voucher) => ({ type: 'CV' as const, voucher })),
      ...postedDisbursementVouchers.map((voucher) => ({ type: 'DV' as const, voucher })),
    ]) {
      const key = `${type}:${voucher.id}`;
      if (linkedDocumentKeys.has(key)) continue;
      if ('checkReleases' in voucher ? !getDisbursementVoucherCheckReleaseState(voucher).allReleased : !isCashVoucherReleased(voucher)) {
        awaitingCheckReleaseDocuments.push({
          type,
          documentId: voucher.id.toString(),
          number: voucher.transactionNo,
          documentDate: voucher.documentDate,
          status: voucher.status,
          amount: sourceAmount(voucher),
        });
        linkedDocumentKeys.add(key);
        continue;
      }
      const amount = sourceAmount(voucher);
      const journal = await tx.journalEntryHeader.findFirst({
        where: { companyId: advance.companyId, referenceType: type, referenceId: voucher.id },
        include: { details: true },
      });
      const advanceDebit =
        journal?.details
          .filter((line) => employeeAccounts.some((employee) => employee.accountId === line.accountId))
          .reduce((sum, line) => sum.plus(line.debit).minus(line.credit), zero()) ?? zero();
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
        documentDate: voucher.documentDate,
        purpose: Purpose.ADVANCE_RELEASE,
        amount,
        status: voucher.status,
        effective: true,
        awaitingCheckRelease: false,
        journal,
      });
      linkedDocumentKeys.add(key);
    }
    const unlinkedPostedSources = [
      ...postedCashVouchers.map((voucher) => `CV:${voucher.id}`),
      ...postedDisbursementVouchers.map((voucher) => `DV:${voucher.id}`),
    ].filter((key) => !linkedDocumentKeys.has(key));
    const total = (purpose: Purpose) => documents.filter((d) => d.purpose === purpose && d.effective).reduce((sum, d) => sum.plus(d.amount), zero());
    const released = total(Purpose.ADVANCE_RELEASE);
    const refunded = total(Purpose.REFUND);
    const reimbursed = total(Purpose.REIMBURSEMENT);
    let liquidated = zero();
    let grossLiquidated = zero();
    let liquidationWithholding = zero();
    let employeePayable = zero();
    let reimbursementJournal:
      | { id: string; number: string; date: Date; remarks: string | null; projectId: bigint | null; projectCode: string | null; projectName: string | null }
      | undefined;
    // Latest qualifying posted liquidation JV, with or without employee payable; refunds copy its Remarks.
    let liquidationJournal: { id: string; number: string; remarks: string | null } | undefined;
    const { accountId: payableAccountId } = await this.employeePayableAccount(tx, advance);
    const paidEmployeePayable = documents
      .filter((document) => document.purpose === Purpose.REIMBURSEMENT && document.effective)
      .reduce(
        (sum, document) =>
          sum.plus(
            document.journal
              ? document.journal.details.filter((line) => line.accountId === payableAccountId).reduce((debit, line) => debit.plus(line.debit), zero())
              : document.amount,
          ),
        zero(),
      );
    let finalPosted = false;
    const liquidatedByRelease = new Map<string, Prisma.Decimal>();
    // The document workflow records expenses in JVs copied from the posted release vouchers.
    const releases = documents.filter((document) => document.purpose === Purpose.ADVANCE_RELEASE && document.effective);
    if (releases.length) {
      const vouchers = await tx.journalVoucher.findMany({
        where: {
          companyId: advance.companyId,
          branchUnitId: advance.branchUnitId!,
          status: 'POSTED',
          currencyCode: advance.currencyCode,
          exchangeRate: advance.exchangeRate,
          OR: journalReleaseFilters(releases),
        },
        include: { details: { orderBy: { lineNumber: 'asc' } } },
        orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
      });
      const completed = new Set<string>();
      let clearedTotal = zero();
      let payableTotal = zero();
      for (const voucher of vouchers) {
        const linkedReleases = journalLinkedReleases(voucher, releases);
        // A payment voucher combining multiple advances cannot attribute its posting to this CA reliably.
        if (!linkedReleases.length || linkedReleases.some((release) => release.journal && !money(release.journal.totalDebit).eq(release.amount))) continue;
        const journal = await tx.journalEntryHeader.findFirst({
          where: { companyId: advance.companyId, referenceType: 'JV', referenceId: voucher.id, status: 'Posted' },
          include: { details: true },
        });
        if (!journal || journal.status !== 'Posted' || !money(journal.totalDebit).gt(0) || !money(journal.totalDebit).eq(journal.totalCredit)) continue;
        const employeeLines = journal.details.filter((line) => employeeAccounts.some((employee) => employee.partyCode === line.partyCodeSnapshot));
        const advanceCleared = journal.details.filter(isEmployeeAdvanceLine).reduce((sum, line) => sum.plus(line.credit).minus(line.debit), zero());
        const clearedByRelease = linkedReleases.map((release) => ({
          release,
          amount: journal.details
            .filter((line) => isEmployeeAdvanceLine(line) && line.refNo === `${release.type}:${release.number}`)
            .reduce((sum, line) => sum.plus(line.credit).minus(line.debit), zero()),
        }));
        if (linkedReleases.length === 1 && clearedByRelease[0].amount.eq(0)) clearedByRelease[0].amount = advanceCleared;
        if (clearedByRelease.some(({ amount }) => amount.lt(0)) || !clearedByRelease.reduce((sum, item) => sum.plus(item.amount), zero()).eq(advanceCleared))
          continue;
        const payable = employeeLines
          .filter((line) => line.accountId === payableAccountId)
          .reduce((sum, line) => sum.plus(line.credit).minus(line.debit), zero());
        if (advanceCleared.lt(0) || payable.lt(0) || !advanceCleared.plus(payable).gt(0)) continue;
        employeePayable = employeePayable.plus(payable);
        // Supplier expenses include VAT. The employee funds the net payment after
        // withholding, evidenced by the posted advance and employee payable credits.
        const grossExpenses = journalVoucherSourceDetails(voucher).reduce<Prisma.Decimal>((sum, detail) => {
          if (!detail || typeof detail !== 'object' || Array.isArray(detail) || detail.source !== 'JV') return sum;
          const amount = detail.grossAmount;
          return typeof amount === 'number' && Number.isFinite(amount) ? sum.plus(money(amount)) : sum;
        }, zero());
        // Require agreement with the balanced posted journal; legacy or mismatched
        // detail metadata falls back to the posted employee-account amounts.
        const usesGrossExpenses = grossExpenses.gt(0) && grossExpenses.gte(advanceCleared.plus(payable)) && grossExpenses.eq(money(journal.totalDebit));
        liquidationJournal ??= { id: voucher.id.toString(), number: voucher.transactionNo, remarks: voucher.remarks };
        if (payable.gt(0))
          reimbursementJournal ??= {
            id: voucher.id.toString(),
            number: voucher.transactionNo,
            date: voucher.documentDate,
            remarks: voucher.remarks,
            projectId: voucher.projectId,
            projectCode: voucher.projectCodeSnapshot,
            projectName: voucher.projectNameSnapshot,
          };
        const expenseAmount = advanceCleared.plus(payable);
        grossLiquidated = grossLiquidated.plus(usesGrossExpenses ? grossExpenses : expenseAmount);
        liquidationWithholding = liquidationWithholding.plus(usesGrossExpenses ? grossExpenses.minus(expenseAmount) : zero());
        for (const { release, amount } of clearedByRelease) {
          const releaseKey = `${release.type}:${release.documentId}`;
          liquidatedByRelease.set(releaseKey, (liquidatedByRelease.get(releaseKey) ?? zero()).plus(amount));
          completed.add(releaseKey);
        }
        liquidated = liquidated.plus(expenseAmount);
        clearedTotal = clearedTotal.plus(advanceCleared);
        payableTotal = payableTotal.plus(payable);
      }
      finalPosted =
        clearedTotal.lte(released) &&
        (payableTotal.eq(0) || clearedTotal.eq(released) || paidEmployeePayable.eq(payableTotal)) &&
        released.plus(advance.cancelledReleaseAmount).eq(advance.approvedAmount ?? advance.amount) &&
        releases.every((release) => completed.has(`${release.type}:${release.documentId}`));
    }
    // Liquidation is always required: a Cash Advance completes only through posted JV liquidation and settlement.
    const calculated = calculateCashAdvanceSettlement({ released, liquidated, refunded, reimbursed, employeePayable, finalPosted });
    const advanceBalance = calculated.advanceOutstanding;
    const payableBalance = calculated.reimbursementOutstanding;
    const postedPayableBalance = employeePayable.minus(paidEmployeePayable);
    const canDraftReimbursementCheck = Boolean(
      reimbursementJournal && payableAccountId && !postedPayableBalance.lt(0) && payableBalance.lte(postedPayableBalance),
    );
    const settlementStatus = calculated.status;
    // A cancelled remainder completes the release commitment: the advance is then fully released.
    const releaseStatus = released.eq(0)
      ? 'Not Released'
      : released.plus(advance.cancelledReleaseAmount).gte(money(advance.approvedAmount ?? advance.amount))
        ? 'Fully Released'
        : 'Partially Released';
    const commitmentComplete = released.plus(advance.cancelledReleaseAmount).eq(advance.approvedAmount ?? advance.amount);
    const pendingDocuments = documents.some((d) => !d.effective && !['CANCELLED', 'DISAPPROVED'].includes(d.status));
    const pendingLiquidation = releases.length
      ? Boolean(
          await tx.journalVoucher.findFirst({
            where: {
              companyId: advance.companyId,
              branchUnitId: advance.branchUnitId!,
              status: { in: ['DRAFT', 'FOR_APPROVAL'] },
              OR: journalReleaseFilters(releases),
            },
            select: { id: true },
          }),
        )
      : false;
    for (const document of documents) {
      if (document.awaitingCheckRelease && document.purpose === Purpose.ADVANCE_RELEASE)
        awaitingCheckReleaseDocuments.push({
          type: document.type === 'CV' ? 'CV' : 'DV',
          documentId: document.documentId,
          number: document.number,
          documentDate: document.documentDate,
          status: document.status,
          amount: document.amount,
        });
    }
    const canClose =
      finalPosted &&
      !pendingLiquidation &&
      !pendingReleaseVoucher &&
      awaitingCheckReleaseDocuments.length === 0 &&
      unlinkedPostedSources.length === 0 &&
      commitmentComplete &&
      settlementStatus === 'Settled' &&
      postedPayableBalance.eq(0) &&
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
      documents,
      released,
      refunded,
      reimbursed,
      liquidated,
      employeePayable,
      grossLiquidated,
      liquidationWithholding,
      liquidatedByRelease,
      pendingLiquidation,
      finalPosted,
      advanceBalance,
      payableBalance,
      postedPayableBalance,
      reimbursementJournal,
      liquidationJournal,
      canDraftReimbursementCheck,
      settlementStatus,
      releaseStatus,
      liquidationProgress,
      commitmentComplete,
      pendingReleaseVoucher,
      awaitingCheckReleaseDocuments,
      pendingReleaseDocuments: pendingReleaseDocuments.map(({ type, voucher }) => ({ type, voucher, amount: sourceAmount(voucher) })),
      unlinkedPostedSources,
      canClose,
    };
  }

  async getLiquidationSourceBalance(tx: Tx, companyId: number, type: 'CV' | 'DV', sourceId: bigint, lock = false) {
    return (await this.getLiquidationSourceAvailability(tx, companyId, type, sourceId, lock))?.availableAmount ?? zero();
  }

  /** A release voucher copies the Cash Advance into at least one of its lines (line cashAdvanceId). */
  private async voucherReleasesAdvance(tx: Prisma.TransactionClient, type: 'CV' | 'DV', voucherId: bigint, advanceId: bigint) {
    const count =
      type === 'CV'
        ? await tx.cashVoucherDetail.count({ where: { cvId: voucherId, cashAdvanceId: advanceId } })
        : await tx.disbursementVoucherDetail.count({ where: { dvId: voucherId, cashAdvanceId: advanceId } });
    return count > 0;
  }

  async getJournalVoucherReleaseMode(companyId: number, branchUnitId: number, tx: Prisma.TransactionClient) {
    return (await this.moduleSettings.getCashAdvanceSettings(companyId, branchUnitId, tx)).journalVoucherReleaseMode;
  }

  private findReleaseAdvances(tx: Tx, companyId: number, type: 'CV' | 'DV', sourceId: bigint) {
    return tx.cashAdvance.findMany({
      where: {
        companyId,
        deletedAt: null,
        OR: [
          { settlementDocuments: { some: { ...settlementDocumentForeignKey(type, sourceId), purpose: Purpose.ADVANCE_RELEASE } } },
          type === 'CV' ? { cashVoucherDetails: { some: { cvId: sourceId } } } : { disbursementVoucherDetails: { some: { dvId: sourceId } } },
        ],
      },
      include: {
        party: {
          select: {
            userId: true,
            employeePayableDisbursementType: { select: { id: true, name: true, expenseCoaId: true } },
            partyTypes: true,
          },
        },
        disbursementType: { select: { name: true } },
        cashAdvanceType: { select: { name: true, advanceAccountId: true } },
      },
      take: 2,
    });
  }

  async getLiquidationSourceAvailability(tx: Tx, companyId: number, type: 'CV' | 'DV', sourceId: bigint, lock = false) {
    const advances = await this.findReleaseAdvances(tx, companyId, type, sourceId);
    if (advances.length !== 1) return null;
    const advance = advances[0];
    if (lock) await this.lockAdvanceForSettlement(tx, advance.id);
    if (
      (advance.status !== CashAdvanceStatus.POSTED && advance.status !== CashAdvanceStatus.CLOSED) ||
      !advance.partyId ||
      !advance.party?.partyTypes.includes(PartyType.EMPLOYEE) ||
      !advance.disbursementAccountId
    )
      return null;
    const state = await this.state(tx, advance);
    const release = state.documents.find(
      (document) => document.type === type && document.documentId === sourceId.toString() && document.purpose === Purpose.ADVANCE_RELEASE && document.effective,
    );
    if (!release) {
      // Posted release voucher whose cash or checks are not all released: known source, nothing to liquidate yet.
      const awaitingCheckRelease = state.awaitingCheckReleaseDocuments.some(
        (document) => document.type === type && document.documentId === sourceId.toString(),
      );
      if (!awaitingCheckRelease) return null;
      return {
        cashAdvanceId: advance.id.toString(),
        cashAdvanceNo: advance.transactionNo,
        cashAdvanceStatus: advance.status,
        releasedAmount: zero(),
        cashAdvanceBalance: Prisma.Decimal.max(zero(), state.advanceBalance),
        availableAmount: zero(),
        awaitingCheckRelease: true,
      };
    }
    const hasPendingRefund = state.documents.some(
      (document) => document.purpose === Purpose.REFUND && !document.effective && !['CANCELLED', 'DISAPPROVED'].includes(document.status),
    );
    const sourceBalance = release.amount.minus(state.liquidatedByRelease.get(`${type}:${sourceId}`) ?? zero());
    // Employee payable is an expense paid by the employee, not a clearing of a release.
    // Only posted advance clearings and refunds reduce cash still available to liquidate.
    const unsettledReleaseBalance = state.released
      .minus([...state.liquidatedByRelease.values()].reduce((sum, amount) => sum.plus(amount), zero()))
      .minus(state.refunded);
    const typeSnapshot = advance.cashAdvanceTypeSnapshot;
    // The type snapshot holds the policy at CA creation; advances without a type use Module Settings.
    const snapshotAllowsMultiple =
      typeSnapshot && typeof typeSnapshot === 'object' && !Array.isArray(typeSnapshot) && typeof typeSnapshot.allowMultipleLiquidationJvs === 'boolean'
        ? typeSnapshot.allowMultipleLiquidationJvs
        : (await this.moduleSettings.getCashAdvanceSettings(companyId, advance.branchUnitId)).allowMultipleLiquidationJvs;
    const singleLiquidationJv = !snapshotAllowsMultiple;
    return {
      cashAdvanceId: advance.id.toString(),
      cashAdvanceNo: advance.transactionNo,
      cashAdvanceStatus: advance.status,
      releasedAmount: release.amount,
      cashAdvanceBalance: Prisma.Decimal.max(zero(), state.advanceBalance),
      availableAmount:
        hasPendingRefund || advance.status === CashAdvanceStatus.CLOSED || (singleLiquidationJv && state.liquidated.gt(0))
          ? zero()
          : Prisma.Decimal.max(zero(), Prisma.Decimal.min(sourceBalance, unsettledReleaseBalance)),
      awaitingCheckRelease: false,
    };
  }

  async autoCloseAfterLiquidation(tx: Prisma.TransactionClient, user: AuthUser, voucher: { branchUnitId: number; cvId: bigint | null; dvId: bigint | null }) {
    const sourceId = voucher.cvId ?? voucher.dvId;
    if (!sourceId) return;
    const companyId = getActiveCompanyId(user);
    const advances = await this.findReleaseAdvances(tx, companyId, voucher.cvId ? 'CV' : 'DV', sourceId);
    if (advances.length !== 1 || advances[0].branchUnitId !== voucher.branchUnitId || advances[0].status !== CashAdvanceStatus.POSTED) return;

    await this.lockAdvanceForSettlement(tx, advances[0].id);
    const advance = await this.findAdvance(tx, companyId, advances[0].id);
    if (advance?.branchUnitId === voucher.branchUnitId) await this.autoCloseIfReconciled(tx, user, advance);
  }

  private async autoCloseIfReconciled(
    tx: Tx,
    user: AuthUser,
    advance: Awaited<ReturnType<CashAdvanceSettlementService['advance']>>,
    currentState?: Awaited<ReturnType<CashAdvanceSettlementService['state']>>,
  ) {
    if (advance.status !== CashAdvanceStatus.POSTED) return;
    const settings = await this.moduleSettings.getCashAdvanceSettings(advance.companyId, advance.branchUnitId, tx);
    if (!settings.autoCloseEnabled) return;

    const state = currentState ?? (await this.state(tx, advance));
    if (!state.canClose) return;
    const result = await tx.cashAdvance.updateMany({
      where: { id: advance.id, companyId: advance.companyId, status: CashAdvanceStatus.POSTED, deletedAt: null },
      data: { status: CashAdvanceStatus.CLOSED },
    });
    if (result.count) await this.audit(tx, user, advance.id, advance.companyId, 'CLOSED', { automatic: true, settlementStatus: state.settlementStatus });
  }

  async findProcessSources(
    user: AuthUser,
    documentType: 'CV' | 'DV' | 'JV' | 'AR' | 'CR' | 'OR',
    documentId: string,
  ): Promise<{ sources: CashAdvanceProcessSourceDto[] }> {
    const companyId = await this.access(user, PermissionAction.VIEW);
    ensureModuleAction(user, companyId, documentType, PermissionAction.VIEW, 'You do not have permission to view this process document.');
    const id = parsePositiveBigIntId(documentId);
    if (documentType === 'AR' || documentType === 'CR' || documentType === 'OR') {
      const source = await this.findReceiptSource(user, documentType, documentId);
      return { sources: source ? [{ ...source, role: 'REFUND' }] : [] };
    }
    if (documentType === 'JV') {
      const journal = await this.prisma.journalVoucher.findFirst({ where: { companyId, id }, include: { details: true } });
      if (!journal) return { sources: [] };
      const references = journalVoucherSourceDetails(journal);
      // Combined JVs can have several CV/DV sources; header foreign keys only describe the first.
      const scope = { companyId, branchUnitId: journal.branchUnitId };
      const [cash, disbursement] = await Promise.all([
        this.prisma.cashVoucher.findMany({
          where: {
            ...scope,
            OR: [
              ...(journal.cvId ? [{ id: journal.cvId }] : []),
              { transactionNo: { in: references.filter((row) => row.source === 'CV').map((row) => row.voucherNo) } },
            ],
          },
          select: { id: true },
        }),
        this.prisma.disbursementVoucher.findMany({
          where: {
            ...scope,
            OR: [
              ...(journal.dvId ? [{ id: journal.dvId }] : []),
              { transactionNo: { in: references.filter((row) => row.source === 'DV').map((row) => row.voucherNo) } },
            ],
          },
          select: { id: true },
        }),
      ]);
      const groups = await Promise.all([
        ...cash.map((voucher) => this.findProcessSources(user, 'CV', voucher.id.toString())),
        ...disbursement.map((voucher) => this.findProcessSources(user, 'DV', voucher.id.toString())),
      ]);
      return {
        sources: Array.from(
          new Map(
            groups
              .flatMap((group) => group.sources)
              .filter((source) => source.role === 'ADVANCE_RELEASE')
              .map((source) => [source.id, { ...source, role: 'LIQUIDATION' as const }]),
          ).values(),
        ),
      };
    }
    const foreignKey = settlementDocumentForeignKey(documentType, id);
    const advances = await this.prisma.cashAdvance.findMany({
      where: {
        companyId,
        deletedAt: null,
        OR: [
          { settlementDocuments: { some: foreignKey } },
          documentType === 'CV' ? { cashVoucherDetails: { some: { cvId: id } } } : { disbursementVoucherDetails: { some: { dvId: id } } },
        ],
      },
      select: { id: true, settlementDocuments: { where: foreignKey, select: { purpose: true } } },
      orderBy: { id: 'asc' },
    });
    const sources: CashAdvanceProcessSourceDto[] = [];
    for (const candidate of advances) {
      try {
        const advance = await this.advance(this.prisma, companyId, candidate.id.toString(), user);
        sources.push({ id: advance.id.toString(), no: advance.transactionNo, role: candidate.settlementDocuments[0]?.purpose ?? 'ADVANCE_RELEASE' });
      } catch (error) {
        if (!(error instanceof ForbiddenException)) throw error;
      }
    }
    return { sources };
  }

  async findReceiptSource(user: AuthUser, documentType: 'AR' | 'CR' | 'OR', documentId: string) {
    const companyId = await this.access(user, PermissionAction.VIEW);
    const link = await this.prisma.cashAdvanceSettlementDocument.findUnique({
      where: settlementDocumentForeignKey(documentType, parsePositiveBigIntId(documentId)),
    });
    if (!link || link.companyId !== companyId || link.purpose !== Purpose.REFUND) return null;
    const advance = await this.advance(this.prisma, companyId, link.cashAdvanceId.toString(), user);
    return { id: advance.id.toString(), no: advance.transactionNo };
  }

  async findVoucherSource(user: AuthUser, documentType: 'CV' | 'DV' | 'JV', documentId: string) {
    const companyId = await this.access(user, PermissionAction.VIEW);
    const id = parsePositiveBigIntId(documentId);
    if (documentType === 'JV') {
      const journal = await this.prisma.journalVoucher.findFirst({ where: { id, companyId }, select: { cvId: true, dvId: true } });
      if (!journal) return null;
      if (journal.cvId) return this.findVoucherSource(user, 'CV', journal.cvId.toString());
      if (journal.dvId) return this.findVoucherSource(user, 'DV', journal.dvId.toString());
      return null;
    }
    const advances = await this.prisma.cashAdvance.findMany({
      where: {
        companyId,
        deletedAt: null,
        OR: [
          { settlementDocuments: { some: settlementDocumentForeignKey(documentType, id) } },
          documentType === 'CV' ? { cashVoucherDetails: { some: { cvId: id } } } : { disbursementVoucherDetails: { some: { dvId: id } } },
        ],
      },
      select: { id: true },
      take: 2,
    });
    if (advances.length !== 1) return null;
    const advance = await this.advance(this.prisma, companyId, advances[0].id.toString(), user);
    return { id: advance.id.toString(), no: advance.transactionNo };
  }

  async findSettlementCandidates(user: AuthUser, query: GetCashAdvanceSettlementCandidatesQueryDto) {
    const companyId = await this.access(user, PermissionAction.VIEW);
    if (query.purpose === 'REFUND' && (query.documentType === 'CV' || query.documentType === 'DV'))
      throw new BadRequestException('Refunds require AR, CR or OR.');
    const checkReimbursement = query.purpose === 'REIMBURSEMENT' && (query.documentType === 'CV' || query.documentType === 'DV');
    if (checkReimbursement && !canAccessModuleAction(user, companyId, 'JV', PermissionAction.VIEW)) return { records: [] };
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
      accountId: string | null;
      accountCode: string;
      accountTitle: string;
      blockedReason?: string;
      journalVoucherNo?: string;
      journalVoucherId?: string;
      remarks?: string | null;
      projectId?: string | null;
      projectCode?: string | null;
      projectName?: string | null;
      employeePayableAmount?: number;
      disbursementTypeId?: string;
      disbursementTypeName?: string;
      cashAdvanceTypeName?: string;
      purpose: 'REFUND' | 'REIMBURSEMENT';
    }> = [];
    for (const row of advances) {
      const advance = await this.advance(this.prisma, companyId, row.id.toString(), user);
      if (!advance.partyId || !advance.party?.partyTypes.includes(PartyType.EMPLOYEE)) continue;
      const state = await this.state(this.prisma, advance);
      if (query.purpose === 'REFUND' && query.documentType && query.documentType !== 'CV' && query.documentType !== 'DV') {
        const settings = await this.moduleSettings.getCashAdvanceSettings(companyId, advance.branchUnitId);
        if (!settings.allowedRefundDocumentTypes.includes(query.documentType)) continue;
        const selectedType = state.documents.find(
          (document) => document.purpose === Purpose.REFUND && !['CANCELLED', 'DISAPPROVED'].includes(document.status),
        )?.type;
        if (!settings.allowMultipleRefundDestinations && selectedType && selectedType !== query.documentType) continue;
      }
      const amount = query.purpose === 'REFUND' ? state.advanceBalance : state.payableBalance;
      const checkSource = query.purpose === 'REIMBURSEMENT' ? state.reimbursementJournal : undefined;
      if (
        (query.purpose === 'REFUND' ? !state.finalPosted : !state.finalPosted && (state.commitmentComplete || !state.reimbursementJournal)) ||
        state.pendingLiquidation ||
        state.advanceBalance.lt(0) ||
        state.payableBalance.lt(0) ||
        !amount.gt(0) ||
        (checkReimbursement ? !checkSource || !state.canDraftReimbursementCheck : query.purpose === 'REIMBURSEMENT' && amount.gt(state.postedPayableBalance)) ||
        state.documents.some((document) => document.purpose === query.purpose && !['CANCELLED', 'DISAPPROVED'].includes(document.status) && !document.effective)
      )
        continue;
      const payable = query.purpose === 'REIMBURSEMENT' ? await this.employeePayableAccount(this.prisma, advance) : null;
      const payableType = payable?.disbursementType ?? null;
      const accountId = query.purpose === 'REFUND' ? this.refundAccountId(advance) : payable?.accountId;
      const account = accountId
        ? await this.prisma.chartAccount.findFirst({
            where: { id: accountId, companyId, deletedAt: null },
            select: { id: true, accountCode: true, accountTitle: true },
          })
        : null;
      // A reimbursement without a payable account is listed with a reason instead of disappearing.
      const blockedReason = account ? undefined : MissingEmployeePayableAccountMessage;
      if (!account && query.purpose === 'REFUND') continue;
      records.push({
        id: advance.id.toString(),
        transactionNo: advance.transactionNo,
        documentDate: (checkSource?.date ?? advance.documentDate).toISOString().slice(0, 10),
        branchUnitId: advance.branchUnitId,
        partyId: advance.partyId?.toString() ?? null,
        partyCode: advance.partyCodeSnapshot,
        partyName: advance.partyNameSnapshot,
        currency: advance.currencyCode,
        exchangeRate: Number(advance.exchangeRate),
        availableAmount: amount.toNumber(),
        accountId: account && accountId ? accountId.toString() : null,
        accountCode: account?.accountCode ?? '',
        accountTitle: account?.accountTitle ?? '',
        ...(blockedReason ? { blockedReason } : {}),
        // Refunds follow an under-spent liquidation, which has no reimbursement JV.
        remarks: (query.purpose === 'REFUND' ? state.liquidationJournal?.remarks : state.reimbursementJournal?.remarks) ?? null,
        // Reimbursement vouchers carry the liquidation JV's project, else the Cash Advance's project.
        ...(state.reimbursementJournal?.projectName
          ? {
              projectId: state.reimbursementJournal.projectId?.toString() ?? null,
              projectCode: state.reimbursementJournal.projectCode ?? null,
              projectName: state.reimbursementJournal.projectName,
            }
          : {
              projectId: advance.projectId?.toString() ?? null,
              projectCode: advance.projectCodeSnapshot ?? null,
              projectName: advance.projectNameSnapshot ?? null,
            }),
        // Refund lines are labelled with the Cash Advance Type, whose account they credit.
        ...(query.purpose === 'REFUND' ? { cashAdvanceTypeName: advance.cashAdvanceType?.name ?? snapshotTypeName(advance.cashAdvanceTypeSnapshot) } : {}),
        ...(checkSource
          ? {
              journalVoucherNo: checkSource.number,
              journalVoucherId: checkSource.id,
              employeePayableAmount: amount.toNumber(),
              disbursementTypeId: payableType?.id.toString(),
              disbursementTypeName: payableType?.name ?? undefined,
            }
          : {}),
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
    await this.lockAdvanceForSettlement(tx, advance.id);
    const existing = await tx.cashAdvanceSettlementDocument.findUnique({
      where: settlementDocumentForeignKey(input.documentType, input.documentId),
    });
    // A document already linked to this settlement is re-validated on later status/approval actions,
    // after the CA may have auto-closed; new settlements still require a POSTED Cash Advance.
    const isLinkedToThisAdvance = Boolean(existing && existing.cashAdvanceId === advance.id && existing.purpose === input.purpose);
    const statusAllowsSettlement = advance.status === CashAdvanceStatus.POSTED || (advance.status === CashAdvanceStatus.CLOSED && isLinkedToThisAdvance);
    if (!statusAllowsSettlement || !advance.partyId || !advance.party?.partyTypes.includes(PartyType.EMPLOYEE))
      throw new BadRequestException(
        advance.status === CashAdvanceStatus.CLOSED
          ? `Cash Advance ${advance.transactionNo} is already closed and has no balance left to settle.`
          : 'Cash Advance must be approved and identify an employee for settlement.',
      );
    const state = await this.state(tx, advance);
    if (input.purpose === Purpose.REFUND ? !state.finalPosted : !state.finalPosted && (state.commitmentComplete || !state.reimbursementJournal))
      throw new BadRequestException('Post the Cash Advance liquidation before settlement.');
    if (state.pendingLiquidation)
      throw new BadRequestException('Post or cancel the pending Journal Voucher liquidation before refund or reimbursement settlement.');
    if (existing && (existing.cashAdvanceId !== advance.id || existing.purpose !== input.purpose))
      throw new BadRequestException('Document is already linked to a different Cash Advance settlement.');
    if (input.purpose === Purpose.REFUND && !existing) {
      const settings = await this.moduleSettings.getCashAdvanceSettings(companyId, advance.branchUnitId);
      if (!settings.allowedRefundDocumentTypes.some((type) => type === input.documentType))
        throw new BadRequestException(`${input.documentType} is not enabled for Cash Advance returns in Module Settings.`);
      const selectedType = state.documents.find(
        (document) => document.purpose === Purpose.REFUND && !['CANCELLED', 'DISAPPROVED'].includes(document.status),
      )?.type;
      if (!settings.allowMultipleRefundDestinations && selectedType && selectedType !== input.documentType)
        throw new BadRequestException(`This Cash Advance already uses ${selectedType} for refunds.`);
    }
    if (!existing) ensureModuleAction(user, companyId, 'CA', PermissionAction.VIEW, 'You do not have permission to copy from this Cash Advance.');
    if (state.advanceBalance.lt(0) || state.payableBalance.lt(0))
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
      !new Prisma.Decimal(document.exchangeRate).eq(advance.exchangeRate)
    )
      throw new BadRequestException('Settlement document must match the Cash Advance branch, employee, currency and exchange rate.');
    const directJournalNo =
      (input.documentType === 'CV' || input.documentType === 'DV') &&
      'voucherReferenceNoSnapshot' in document &&
      document.voucherReferenceNoSnapshot?.startsWith('JV:')
        ? document.voucherReferenceNoSnapshot.slice(3)
        : undefined;
    if (directJournalNo !== undefined && (!directJournalNo || directJournalNo !== state.reimbursementJournal?.number)) {
      throw new BadRequestException('Copy the posted Cash Advance liquidation Journal Voucher into the reimbursement voucher.');
    }
    if (directJournalNo && !existing) {
      ensureModuleAction(user, companyId, 'JV', PermissionAction.VIEW, 'You do not have permission to copy from this Journal Voucher.');
    }
    if (['AR', 'CR', 'OR'].includes(input.documentType)) {
      if (!('referenceNo' in document) || document.referenceNo?.trim() !== advance.transactionNo)
        throw new BadRequestException('Refund receipt must reference this Cash Advance number.');
    } else if (!('voucherReferenceNoSnapshot' in document) || (!directJournalNo && !document.voucherReferenceNoSnapshot?.includes(advance.transactionNo))) {
      throw new BadRequestException('Reimbursement voucher must use Cash Advance Reimbursement Copy From.');
    }
    const amount = money('amount' in document ? document.amount : document.grossAmount);
    if (!amount.gt(0)) throw new BadRequestException('Settlement amount must be positive.');
    const alreadyCounted = state.documents.some((row) => row.type === input.documentType && row.documentId === input.documentId.toString() && row.effective);
    const outstanding = input.purpose === Purpose.REFUND ? state.advanceBalance : state.payableBalance;
    const settlementSettings = await this.moduleSettings.getCashAdvanceSettings(companyId, advance.branchUnitId);
    const policySnapshot = advance.cashAdvanceTypeSnapshot;
    const allowPartialReturns =
      policySnapshot && typeof policySnapshot === 'object' && !Array.isArray(policySnapshot) && typeof policySnapshot.allowPartialReturns === 'boolean'
        ? policySnapshot.allowPartialReturns
        : settlementSettings.allowPartialReturns;
    const allowExcessReimbursement =
      policySnapshot && typeof policySnapshot === 'object' && !Array.isArray(policySnapshot) && typeof policySnapshot.allowExcessReimbursement === 'boolean'
        ? policySnapshot.allowExcessReimbursement
        : settlementSettings.allowExcessReimbursement;
    if (input.purpose === Purpose.REFUND && !allowPartialReturns && !alreadyCounted && !amount.eq(outstanding))
      throw new BadRequestException('Partial Cash Advance returns are disabled in Module Settings.');
    if (input.purpose === Purpose.REIMBURSEMENT && !allowExcessReimbursement)
      throw new BadRequestException('Cash Advance reimbursements are disabled in Module Settings.');
    if (!alreadyCounted && amount.gt(outstanding)) throw new BadRequestException('Settlement document exceeds the remaining Cash Advance balance.');
    const draftCheck = directJournalNo && document.status === 'DRAFT';
    if (draftCheck && !state.canDraftReimbursementCheck) throw new BadRequestException(reimbursementPostingMessage(advance.partyNameSnapshot));
    if (!draftCheck) {
      const journal = await tx.journalEntryHeader.findFirst({
        where: { companyId, referenceType: input.documentType, referenceId: input.documentId },
        include: { details: true },
      });
      const payableAccountId = input.purpose === Purpose.REIMBURSEMENT ? (await this.employeePayableAccount(tx, advance)).accountId : null;
      if (input.purpose === Purpose.REIMBURSEMENT && !payableAccountId) throw new BadRequestException(MissingEmployeePayableAccountMessage);
      const accountIds = input.purpose === Purpose.REFUND ? this.refundAccountIds(advance) : payableAccountId ? [payableAccountId] : [];
      const accountId = accountIds[0] ?? null;
      const accountTotal =
        journal?.details
          .filter((line) => line.accountId !== null && accountIds.includes(line.accountId))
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
      if (input.purpose === Purpose.REIMBURSEMENT) {
        const payableBefore = state.postedPayableBalance.plus(alreadyCounted ? accountTotal : zero());
        if (amount.gt(payableBefore)) throw new BadRequestException(reimbursementPostingMessage(advance.partyNameSnapshot));
        if (directJournalNo) {
          if (document.status === 'POSTED' && journal.status !== 'Posted')
            throw new BadRequestException('Post the reimbursement Check Voucher journal with the payment.');
          if (input.documentType === 'DV') {
            const checkMethod = await tx.paymentType.findFirst({
              where: { companyId, name: 'paymentMethod' in document ? document.paymentMethod : '', classification: 'CHECK', status: 'ACTIVE', deletedAt: null },
              select: { id: true },
            });
            if (!checkMethod) throw new BadRequestException('Select an active Check payment method for this reimbursement.');
          }
          if (journal.details.some((line) => line.accountId === accountId && line.debit.gt(0) && line.partyCodeSnapshot !== advance.partyCodeSnapshot)) {
            throw new BadRequestException(`Debit Employee Payable for ${advance.partyNameSnapshot}.`);
          }
        }
      }
    }
    if (!existing) {
      if (state.documents.some((row) => row.purpose === input.purpose && !row.effective && !['CANCELLED', 'DISAPPROVED'].includes(row.status)))
        throw new BadRequestException('Another settlement document is pending for this Cash Advance.');
      await tx.cashAdvanceSettlementDocument.create({
        data: {
          cashAdvanceId: advance.id,
          companyId,
          purpose: input.purpose,
          ...settlementDocumentForeignKey(input.documentType, input.documentId),
        },
      });
    }
    if (document.status === 'POSTED') await this.autoCloseIfReconciled(tx, user, advance, existing ? state : undefined);
  }

  async validateLinkedSettlement(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    documentType: 'CV' | 'DV' | 'AR' | 'CR' | 'OR',
    documentId: bigint,
    expectsReimbursement = false,
  ) {
    const link = await tx.cashAdvanceSettlementDocument.findUnique({ where: settlementDocumentForeignKey(documentType, documentId) });
    if (link?.purpose === Purpose.REIMBURSEMENT || link?.purpose === Purpose.REFUND) {
      await this.reserveCopiedSettlement(tx, user, { advanceId: link.cashAdvanceId, documentType, documentId, purpose: link.purpose });
    } else if (expectsReimbursement) {
      throw new BadRequestException('Cash Advance reimbursement link is missing.');
    }
    // Reimbursement and refund vouchers are not fund releases.
    const isSettlementPayment = link?.purpose === Purpose.REIMBURSEMENT || link?.purpose === Purpose.REFUND;
    if ((documentType === 'CV' || documentType === 'DV') && !isSettlementPayment) await this.stampReleaseDueDates(tx, documentType, documentId);
  }

  /**
   * Records the first effective fund release on each Cash Advance sourced by a posted CV/DV and,
   * for a fund-release due basis, starts the liquidation clock from that release time.
   * A DV that issued checks releases funds only when every check is released; the release time is then
   * the release date of the last check. Idempotent: later installment releases never move the due time.
   */
  async stampReleaseDueDates(tx: Prisma.TransactionClient, documentType: 'CV' | 'DV', documentId: bigint) {
    const disbursementVoucher =
      documentType === 'DV'
        ? await tx.disbursementVoucher.findUnique({
            where: { id: documentId },
            select: { status: true, postedAt: true, updatedAt: true, ...DisbursementVoucherCheckReleaseSelect },
          })
        : null;
    const voucher =
      documentType === 'CV'
        ? await tx.cashVoucher.findUnique({ where: { id: documentId }, select: { status: true, postedAt: true, updatedAt: true, releasedAt: true } })
        : disbursementVoucher;
    if (!voucher) return;
    const allocations =
      documentType === 'CV'
        ? await tx.cashVoucherDetail.findMany({ where: { cashAdvanceId: { not: null }, cvId: documentId }, select: { cashAdvanceId: true } })
        : await tx.disbursementVoucherDetail.findMany({ where: { cashAdvanceId: { not: null }, dvId: documentId }, select: { cashAdvanceId: true } });
    const advanceIds = [...new Set(allocations.flatMap((allocation) => (allocation.cashAdvanceId ? [allocation.cashAdvanceId] : [])))];
    const checkState = disbursementVoucher ? getDisbursementVoucherCheckReleaseState(disbursementVoucher) : null;
    const cashReleasedAt = 'releasedAt' in voucher ? voucher.releasedAt : undefined;
    if (voucher.status !== 'POSTED' || (checkState && !checkState.allReleased) || cashReleasedAt === null) {
      // This voucher no longer releases cash (cancelled, or a cash or check release was undone).
      await this.clearReleaseStampsWithoutRelease(tx, advanceIds);
      return;
    }
    const releasedAt = checkState?.lastReleasedAt ?? cashReleasedAt ?? voucher.postedAt ?? voucher.updatedAt ?? new Date();
    for (const advanceId of advanceIds) {
      const advance = await tx.cashAdvance.findFirst({
        where: { id: advanceId, releasedAt: null },
        select: { id: true, companyId: true, branchUnitId: true, cashAdvanceTypeSnapshot: true },
      });
      if (!advance) continue;
      const snapshot =
        advance.cashAdvanceTypeSnapshot && typeof advance.cashAdvanceTypeSnapshot === 'object' && !Array.isArray(advance.cashAdvanceTypeSnapshot)
          ? advance.cashAdvanceTypeSnapshot
          : null;
      let dueAt: Date | null = null;
      if (snapshot?.dueDateBasis === 'CASH_RELEASE') {
        const hasTerm = typeof snapshot.term === 'number';
        const term = hasTerm
          ? (snapshot.term as number)
          : (await this.moduleSettings.getCashAdvanceSettings(advance.companyId, advance.branchUnitId, tx)).defaultLiquidationHours;
        dueAt = calculateCashAdvanceDueAt(releasedAt, term, hasTerm ? normalizeCashAdvanceTermUnit(snapshot.termUnit) : 'HOUR');
      }
      await tx.cashAdvance.updateMany({
        where: { id: advance.id, releasedAt: null },
        data: { releasedAt, ...(dueAt ? { liquidationDueAt: dueAt, liquidationDueDate: toDueDateOnly(dueAt) } : {}) },
      });
    }
  }

  /**
   * Clears the release date (and a liquidation due date counted from it) of Cash Advances that no longer have
   * any effective release, so they are not shown as released or overdue after a release is undone or cancelled.
   */
  private async clearReleaseStampsWithoutRelease(tx: Prisma.TransactionClient, advanceIds: bigint[]) {
    for (const advanceId of advanceIds) {
      const stamped = await tx.cashAdvance.findFirst({ where: { id: advanceId, releasedAt: { not: null } }, select: { companyId: true } });
      if (!stamped) continue;
      const advance = await this.findAdvance(tx, stamped.companyId, advanceId);
      if (!advance || (await this.state(tx, advance)).released.gt(0)) continue;
      const snapshot =
        advance.cashAdvanceTypeSnapshot && typeof advance.cashAdvanceTypeSnapshot === 'object' && !Array.isArray(advance.cashAdvanceTypeSnapshot)
          ? advance.cashAdvanceTypeSnapshot
          : null;
      await tx.cashAdvance.update({
        where: { id: advanceId },
        data: { releasedAt: null, ...(snapshot?.dueDateBasis === 'CASH_RELEASE' ? { liquidationDueAt: null, liquidationDueDate: null } : {}) },
      });
    }
  }

  /**
   * Re-runs the Cash Advance release and settlement steps after the cash of a CV or a check of a DV changes status.
   * Releasing the cash or the last check of a release voucher stamps the release date; releasing it on a
   * reimbursement or refund voucher can complete the settlement (auto close).
   */
  async onVoucherReleaseChanged(tx: Prisma.TransactionClient, user: AuthUser, type: 'CV' | 'DV', id: bigint) {
    const voucher =
      type === 'CV'
        ? await tx.cashVoucher.findUnique({ where: { id }, select: { companyId: true, status: true } })
        : await tx.disbursementVoucher.findUnique({ where: { id }, select: { companyId: true, status: true } });
    if (!voucher || voucher.status !== 'POSTED') return;
    const link = await tx.cashAdvanceSettlementDocument.findUnique({ where: type === 'CV' ? { cashVoucherId: id } : { disbursementVoucherId: id } });
    const isSettlementPayment = link?.purpose === Purpose.REIMBURSEMENT || link?.purpose === Purpose.REFUND;
    if (!isSettlementPayment) await this.stampReleaseDueDates(tx, type, id);
    const advanceIds = link ? [link.cashAdvanceId] : (await this.findReleaseAdvances(tx, voucher.companyId, type, id)).map((advance) => advance.id);
    for (const advanceId of advanceIds) {
      await this.lockAdvanceForSettlement(tx, advanceId);
      const advance = await this.findAdvance(tx, voucher.companyId, advanceId);
      if (advance) await this.autoCloseIfReconciled(tx, user, advance);
    }
  }

  /**
   * Blocks undoing or cancelling a released check once the Cash Advance it released or reimbursed has moved on:
   * the advance is Closed, or a posted Journal Voucher already liquidates this release DV.
   */
  async assertDisbursementVoucherCheckRevertible(tx: Tx, companyId: number, dvId: bigint, type: 'CV' | 'DV' = 'DV') {
    const link = await tx.cashAdvanceSettlementDocument.findUnique({ where: type === 'CV' ? { cashVoucherId: dvId } : { disbursementVoucherId: dvId } });
    const advances = link
      ? await tx.cashAdvance.findMany({ where: { id: link.cashAdvanceId, companyId, deletedAt: null }, select: { status: true, transactionNo: true } })
      : await this.findReleaseAdvances(tx, companyId, type, dvId);
    const target = type === 'CV' ? 'this Cash Voucher' : 'this check';
    const closed = advances.find((advance) => advance.status === CashAdvanceStatus.CLOSED);
    if (closed) throw new BadRequestException(`Cash Advance ${closed.transactionNo} is already closed. Reopen it before changing ${target}.`);
    if (!advances.length || (link && link.purpose !== Purpose.ADVANCE_RELEASE)) return;
    const voucher =
      type === 'CV'
        ? await tx.cashVoucher.findUnique({ where: { id: dvId }, select: { transactionNo: true } })
        : await tx.disbursementVoucher.findUnique({ where: { id: dvId }, select: { transactionNo: true } });
    const liquidation = await tx.journalVoucher.findFirst({
      where: {
        companyId,
        status: 'POSTED',
        OR: journalReleaseFilters([{ type, documentId: dvId.toString(), number: voucher?.transactionNo ?? null }]),
      },
      select: { transactionNo: true },
    });
    if (liquidation)
      throw new BadRequestException(`Journal Voucher ${liquidation.transactionNo} already liquidates this release. Reverse the liquidation first.`);
  }

  async lockAdvanceForSettlement(tx: Prisma.TransactionClient, advanceId: bigint) {
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(7095::int, ${advanceId}::int)`);
  }

  /** Limit usage in the advance's own currency; pass the caller's transaction so reads follow its locks. */
  async getLimitUsage(companyId: number, advanceId: bigint, client?: Prisma.TransactionClient): Promise<Prisma.Decimal> {
    const db = client ?? this.prisma;
    const advance = await this.findAdvance(db, companyId, advanceId);
    if (!advance) return new Prisma.Decimal(0);
    const state = await this.state(db, advance);
    const approved = new Prisma.Decimal(advance.approvedAmount ?? advance.amount);
    const unreleased = Prisma.Decimal.max(new Prisma.Decimal(0), approved.minus(state.released).minus(advance.cancelledReleaseAmount));
    return unreleased.plus(state.advanceBalance);
  }

  async accountingEntries(user: AuthUser, id: string): Promise<CashAdvanceAccountingEntriesResponseDto> {
    const companyId = await this.access(user, PermissionAction.VIEW);
    const advance = await this.advance(this.prisma, companyId, id, user);
    const links = (await this.prisma.cashAdvanceSettlementDocument.findMany({ where: { companyId, cashAdvanceId: advance.id } })).map(
      withSettlementDocumentRef,
    );
    const scope = { companyId, branchUnitId: advance.branchUnitId, deletedAt: null };
    // A legacy branchless CA cannot own branch-required receipts or journals.
    const requiredBranch = advance.branchUnitId ?? { in: [] as number[] };
    const allocationWhere = { details: { some: { cashAdvanceId: advance.id } } };
    const allocationInclude = { details: true };
    const linkedIds = (type: string) => links.filter((link) => link.documentType === type).map((link) => link.documentId);
    const [cashVouchers, disbursementVouchers, acknowledgements, collections, officials] = await Promise.all([
      this.prisma.cashVoucher.findMany({ where: { ...scope, OR: [{ id: { in: linkedIds('CV') } }, allocationWhere] }, include: allocationInclude }),
      this.prisma.disbursementVoucher.findMany({ where: { ...scope, OR: [{ id: { in: linkedIds('DV') } }, allocationWhere] }, include: allocationInclude }),
      this.prisma.acknowledgementReceipt.findMany({ where: { ...scope, branchUnitId: requiredBranch, id: { in: linkedIds('AR') } } }),
      this.prisma.collectionReceipt.findMany({ where: { ...scope, branchUnitId: requiredBranch, id: { in: linkedIds('CR') } } }),
      this.prisma.officialReceipt.findMany({ where: { ...scope, branchUnitId: requiredBranch, id: { in: linkedIds('OR') } } }),
    ]);
    const documents = new Map<string, CashAdvanceAccountingDocumentDto>();
    type SourceDocument = { id: bigint; transactionNo: string; documentDate: Date; status: string; currencyCode: string };
    const add = (
      type: CashAdvanceAccountingDocumentDto['type'],
      purpose: CashAdvanceAccountingDocumentDto['purpose'],
      doc: SourceDocument,
      sharedVoucher = false,
    ) => {
      const key = `${type}:${doc.id}`;
      documents.set(key, {
        key,
        type,
        documentId: doc.id.toString(),
        number: doc.transactionNo,
        documentDate: doc.documentDate.toISOString(),
        purpose,
        status: doc.status,
        currencyCode: doc.currencyCode,
        sharedVoucher,
        availability: canAccessModuleAction(user, companyId, type, PermissionAction.VIEW) ? 'UNPOSTED' : 'FORBIDDEN',
        journal: null,
      });
    };
    for (const { type, vouchers } of [
      { type: 'CV' as const, vouchers: cashVouchers },
      { type: 'DV' as const, vouchers: disbursementVouchers },
    ]) {
      for (const voucher of vouchers) {
        const link = links.find((item) => item.documentType === type && item.documentId === voucher.id);
        const shared = voucher.details.some((detail) => detail.cashAdvanceId !== null && detail.cashAdvanceId !== advance.id);
        add(type, link?.purpose ?? 'ADVANCE_RELEASE', voucher, shared);
      }
    }
    for (const { type, receipts } of [
      { type: 'AR' as const, receipts: acknowledgements },
      { type: 'CR' as const, receipts: collections },
      { type: 'OR' as const, receipts: officials },
    ]) {
      for (const receipt of receipts) add(type, 'REFUND', receipt);
    }
    // Keep explicit links visible when their document was deleted or is outside this branch.
    for (const link of links) {
      const key = `${link.documentType}:${link.documentId}`;
      if (!documents.has(key))
        documents.set(key, {
          key,
          type: link.documentType,
          documentId: link.documentId.toString(),
          number: null,
          documentDate: null,
          purpose: link.purpose,
          status: 'MISSING',
          currencyCode: advance.currencyCode,
          sharedVoucher: false,
          availability: 'MISSING_DOCUMENT',
          journal: null,
        });
    }
    const releases = [...documents.values()].filter((document) => document.purpose === 'ADVANCE_RELEASE' && document.status !== 'MISSING');
    const filters = journalReleaseFilters(releases);
    const journals = filters.length
      ? await this.prisma.journalVoucher.findMany({
          where: { companyId, branchUnitId: requiredBranch, OR: filters },
          include: { details: { orderBy: { lineNumber: 'asc' } } },
        })
      : [];
    for (const journal of journals) {
      const sources = journalLinkedReleases(journal, releases);
      const shared =
        sources.some((source) => source.sharedVoucher) ||
        journalVoucherSourceDetails(journal).some(
          (detail) =>
            (detail.source === 'CV' || detail.source === 'DV') &&
            !releases.some((release) => release.type === detail.source && release.number === detail.voucherNo),
        );
      add('JV', 'LIQUIDATION', journal, shared);
    }
    const postedDocuments = [...documents.values()].filter((document) => document.status === 'POSTED' && document.availability !== 'FORBIDDEN');
    const headers = postedDocuments.length
      ? await this.prisma.journalEntryHeader.findMany({
          where: {
            companyId,
            branchUnitId: requiredBranch,
            status: 'Posted',
            OR: postedDocuments.map((document) => ({ referenceType: document.type, referenceId: BigInt(document.documentId) })),
          },
          include: { details: { orderBy: { lineNumber: 'asc' } } },
        })
      : [];
    for (const document of postedDocuments) {
      const header = headers.find((entry) => entry.referenceType === document.type && entry.referenceId.toString() === document.documentId);
      if (!header?.details.length) {
        document.availability = 'MISSING_JOURNAL';
        continue;
      }
      const totalDebit = header.details.reduce((sum, row) => sum.plus(row.debit), zero());
      const totalCredit = header.details.reduce((sum, row) => sum.plus(row.credit), zero());
      document.availability = 'AVAILABLE';
      document.journal = {
        currencyCode: header.currencyCode,
        totalDebit: totalDebit.toFixed(2),
        totalCredit: totalCredit.toFixed(2),
        variance: totalDebit.minus(totalCredit).abs().toFixed(2),
        rows: header.details.map((row) => ({
          id: row.id.toString(),
          lineNumber: row.lineNumber,
          accountCode: row.accountCodeSnapshot,
          accountTitle: row.accountTitleSnapshot,
          particulars: row.particulars ?? '',
          debit: row.debit.toFixed(2),
          credit: row.credit.toFixed(2),
        })),
      };
    }
    const order = { ADVANCE_RELEASE: 0, LIQUIDATION: 1, REIMBURSEMENT: 2, REFUND: 3 };
    return {
      documents: [...documents.values()].sort(
        (a, b) =>
          order[a.purpose] - order[b.purpose] ||
          (a.documentDate ?? '').localeCompare(b.documentDate ?? '') ||
          a.key.localeCompare(b.key, undefined, { numeric: true }),
      ),
    };
  }

  async summary(user: AuthUser, id: string) {
    const companyId = await this.access(user, PermissionAction.VIEW);
    const advance = await this.advance(this.prisma, companyId, id, user);
    const state = await this.state(this.prisma, advance);
    const paymentDocuments = state.documents.filter((document) => document.type === 'CV' || document.type === 'DV');
    const pendingReleaseDocuments = state.pendingReleaseDocuments.filter(
      ({ type, voucher }) => !paymentDocuments.some((document) => document.type === type && document.documentId === voucher.id.toString()),
    );
    const journalReleaseDocuments = [
      ...paymentDocuments,
      ...pendingReleaseDocuments.map(({ type, voucher }) => ({ type, documentId: voucher.id.toString(), number: voucher.transactionNo })),
    ];
    const journalSources = journalReleaseFilters(journalReleaseDocuments);
    const journalVouchers = journalSources.length
      ? await this.prisma.journalVoucher.findMany({
          where: {
            companyId,
            ...(advance.branchUnitId ? { branchUnitId: advance.branchUnitId } : {}),
            OR: journalSources,
          },
          include: { details: { orderBy: { lineNumber: 'asc' } } },
          orderBy: [{ documentDate: 'asc' }, { id: 'asc' }],
        })
      : [];
    const journalHeaders = journalVouchers.length
      ? await this.prisma.journalEntryHeader.findMany({
          where: { companyId, referenceType: 'JV', referenceId: { in: journalVouchers.map((voucher) => voucher.id) } },
          select: { referenceId: true, totalDebit: true },
        })
      : [];
    const journalAmountById = new Map(journalHeaders.map((header) => [header.referenceId.toString(), money(header.totalDebit).toFixed(2)]));
    const needsReconciliation =
      state.advanceBalance.lt(0) ||
      state.payableBalance.lt(0) ||
      state.postedPayableBalance.lt(0) ||
      (advance.status === CashAdvanceStatus.CLOSED && !state.canClose);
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
        ? 'Liquidated'
        : advance.status !== CashAdvanceStatus.POSTED
          ? requestStatus
          : state.finalPosted
            ? state.settlementStatus === 'Settled'
              ? 'Liquidated'
              : state.liquidated.gt(state.released)
                ? 'Over Liquidated'
                : state.liquidated.lt(state.released)
                  ? 'Under Liquidation'
                  : 'Liquidated'
            : state.releaseStatus === 'Not Released'
              ? 'For Release'
              : state.releaseStatus;
    const can = (action: PermissionAction) => canAccessModuleAction(user, companyId, 'CA', action);
    const settings = await this.moduleSettings.getCashAdvanceSettings(companyId, advance.branchUnitId);
    const refundDocumentType =
      state.documents.find((document) => document.purpose === Purpose.REFUND && !['CANCELLED', 'DISAPPROVED'].includes(document.status))?.type ?? null;
    const releaseConfirmations = await this.prisma.cashAdvanceReleaseConfirmation.findMany({
      where: { companyId, cashAdvanceId: advance.id },
      orderBy: { confirmedAt: 'asc' },
    });
    const confirmerIds = [...new Set(releaseConfirmations.flatMap((confirmation) => (confirmation.confirmedByUserId ? [confirmation.confirmedByUserId] : [])))];
    const confirmerNames = confirmerIds.length ? await this.core.auditUserNames(confirmerIds) : new Map<number, string>();
    return {
      id: advance.id.toString(),
      transactionNo: advance.transactionNo,
      releaseConfirmations: releaseConfirmations.map((confirmation) => ({
        documentType: confirmation.cashVoucherId ? 'CV' : 'DV',
        documentId: (confirmation.cashVoucherId ?? confirmation.disbursementVoucherId)!.toString(),
        reason: confirmation.reason,
        confirmedBy: confirmation.confirmedByUserId ? (confirmerNames.get(confirmation.confirmedByUserId) ?? null) : null,
        confirmedAt: confirmation.confirmedAt.toISOString(),
      })),
      documentDate: advance.documentDate?.toISOString().slice(0, 10) ?? null,
      currencyCode: advance.currencyCode,
      allowMultipleRefundDestinations: settings.allowMultipleRefundDestinations,
      allowedRefundDocumentTypes: settings.allowedRefundDocumentTypes,
      approvalAmountEnabled: settings.approvalAmountEnabled,
      refundDocumentType,
      classificationWarning:
        state.released.gt(0) && (!advance.partyId || !advance.party?.partyTypes.includes(PartyType.EMPLOYEE))
          ? 'Refund or reimbursement requires the Advance Recipient to be an employee.'
          : null,
      reimbursementWarning:
        state.payableBalance.gt(0) && state.payableBalance.gt(state.postedPayableBalance)
          ? reimbursementPostingMessage(advance.partyNameSnapshot)
          : !state.finalPosted && state.commitmentComplete && state.payableBalance.gt(0)
            ? 'Reimbursement is pending final liquidation. Post or reconcile the Journal Voucher entries clearing Employee Advance before creating a Cash Voucher or Disbursement Voucher.'
            : null,
      reimbursementJournalId:
        advance.status === CashAdvanceStatus.POSTED &&
        (state.finalPosted || !state.commitmentComplete) &&
        !state.pendingLiquidation &&
        state.payableBalance.gt(0) &&
        state.canDraftReimbursementCheck
          ? state.reimbursementJournal?.id
          : undefined,
      historicalWarning: state.unlinkedPostedSources.length
        ? `Posted source vouchers need CA linkage: ${state.unlinkedPostedSources.join(', ')}. Review their payment and journal evidence before linking.`
        : null,
      requestStatus,
      releaseStatus: state.releaseStatus,
      liquidationProgress: state.liquidationProgress,
      financialStatus,
      settlementStatus: state.settlementStatus,
      outcome:
        needsReconciliation ||
        (!state.finalPosted && !(!state.commitmentComplete && state.reimbursementJournal && state.payableBalance.gt(0) && state.canDraftReimbursementCheck))
          ? null
          : state.liquidated.eq(state.released)
            ? 'Exact'
            : state.liquidated.gt(state.released)
              ? 'For Reimbursement'
              : 'For Refund',
      lifecycle: advance.status === CashAdvanceStatus.CLOSED && !needsReconciliation ? 'Closed' : 'Open',
      displayStatus,
      needsReconciliation,
      overdue: Boolean(
        advance.status === CashAdvanceStatus.POSTED &&
        advance.liquidationDueDate &&
        advance.liquidationDueDate.toISOString().slice(0, 10) < new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()) &&
        !state.canClose,
      ),
      amounts: {
        requested: money(advance.amount).toFixed(2),
        approved:
          advance.status === CashAdvanceStatus.POSTED || advance.status === CashAdvanceStatus.CLOSED
            ? money(advance.approvedAmount ?? advance.amount).toFixed(2)
            : '0.00',
        released: state.released.toFixed(2),
        liquidated: state.liquidated.toFixed(2),
        employeePayable: state.employeePayable.toFixed(2),
        grossLiquidated: state.grossLiquidated.toFixed(2),
        liquidationWithholding: state.liquidationWithholding.toFixed(2),
        refunded: state.refunded.toFixed(2),
        reimbursed: state.reimbursed.toFixed(2),
        advanceOutstanding: state.advanceBalance.toFixed(2),
        reimbursementOutstanding: state.payableBalance.toFixed(2),
        releaseCancelled: money(advance.cancelledReleaseAmount).toFixed(2),
      },
      canClose: state.canClose,
      canManuallyClose: !settings.autoCloseEnabled && state.canClose && advance.status === CashAdvanceStatus.POSTED && can(PermissionAction.UPDATE),
      permissions: {
        canCreate: can(PermissionAction.CREATE),
        canUpdate: can(PermissionAction.UPDATE),
        canCancel: can(PermissionAction.CANCEL),
        canCreateCv: canAccessModuleAction(user, companyId, 'CV', PermissionAction.CREATE),
        canCreateDv: canAccessModuleAction(user, companyId, 'DV', PermissionAction.CREATE),
        canCreateReimbursementCash:
          canAccessModuleAction(user, companyId, 'CV', PermissionAction.CREATE) && canAccessModuleAction(user, companyId, 'JV', PermissionAction.VIEW),
        canCreateReimbursementCheck:
          canAccessModuleAction(user, companyId, 'DV', PermissionAction.CREATE) && canAccessModuleAction(user, companyId, 'JV', PermissionAction.VIEW),
        canCreateAr: canAccessModuleAction(user, companyId, 'AR', PermissionAction.CREATE),
        canCreateCr: canAccessModuleAction(user, companyId, 'CR', PermissionAction.CREATE),
        canCreateOr: canAccessModuleAction(user, companyId, 'OR', PermissionAction.CREATE),
      },
      documents: state.documents.map((d) => ({
        id: d.id,
        type: d.type,
        documentId: d.documentId,
        number: d.number,
        documentDate: d.documentDate?.toISOString() ?? null,
        purpose: d.purpose,
        amount: d.amount.toFixed(2),
        status: d.status,
        effective: d.effective,
        awaitingCheckRelease: d.awaitingCheckRelease,
      })),
      // Posted DVs that do not count yet because some of their checks are not released.
      awaitingCheckReleaseDocuments: state.awaitingCheckReleaseDocuments.map((document) => ({
        ...document,
        documentDate: document.documentDate?.toISOString() ?? null,
        amount: document.amount.toFixed(2),
      })),
      pendingReleaseDocuments: pendingReleaseDocuments.map(({ type, voucher, amount }) => ({
        type,
        documentId: voucher.id.toString(),
        number: voucher.transactionNo,
        documentDate: voucher.documentDate?.toISOString() ?? null,
        status: voucher.status,
        amount: amount.toFixed(2),
      })),
      journalVouchers: journalVouchers.map((voucher) => ({
        id: voucher.id.toString(),
        number: voucher.transactionNo,
        documentDate: voucher.documentDate.toISOString(),
        status: voucher.status,
        amount:
          journalAmountById.get(voucher.id.toString()) ??
          (Array.isArray(voucher.draftLines)
            ? money(getJournalVoucherTotals(voucher.draftLines as Array<{ debit: number | string; credit: number | string }>).debit).toFixed(2)
            : null),
        sourceType: voucher.cvId ? 'CV' : 'DV',
        sourceDocumentId: (voucher.cvId ?? voucher.dvId)!.toString(),
        sources: journalLinkedReleases(voucher, journalReleaseDocuments).map((release) => ({ type: release.type, documentId: release.documentId })),
      })),
    };
  }

  async linkDocument(user: AuthUser, id: string, dto: LinkCashAdvanceDocumentDto) {
    const companyId = await this.access(user, PermissionAction.UPDATE);
    return this.locked(user, companyId, id, async (tx, advance) => {
      if (advance.status !== CashAdvanceStatus.POSTED) throw new BadRequestException('Cash Advance must be approved.');
      if (!advance.partyId || !advance.party?.partyTypes.includes(PartyType.EMPLOYEE)) throw new BadRequestException('Cash Advance must identify an employee.');
      if ((dto.purpose === Purpose.REFUND) !== (['AR', 'CR', 'OR'] as string[]).includes(dto.documentType))
        throw new BadRequestException('Refunds require AR, CR or OR; releases and reimbursements require CV or DV.');
      const refundSettings = dto.purpose === Purpose.REFUND ? await this.moduleSettings.getCashAdvanceSettings(companyId, advance.branchUnitId) : null;
      if (refundSettings && !refundSettings.allowedRefundDocumentTypes.some((type) => type === dto.documentType))
        throw new BadRequestException(`${dto.documentType} is not enabled for Cash Advance returns in Module Settings.`);
      const documentId = parsePositiveBigIntId(dto.documentId);
      const exists = await tx.cashAdvanceSettlementDocument.findUnique({ where: settlementDocumentForeignKey(dto.documentType, documentId) });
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
        (dto.purpose === Purpose.ADVANCE_RELEASE && !(await this.voucherReleasesAdvance(tx, dto.documentType as 'CV' | 'DV', documentId, advance.id)))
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
      const advanceAccount = advance.disbursementAccountId;
      const payableAccount = dto.purpose === Purpose.REIMBURSEMENT ? (await this.employeePayableAccount(tx, advance)).accountId : null;
      if (dto.purpose === Purpose.REIMBURSEMENT && !payableAccount) throw new BadRequestException(MissingEmployeePayableAccountMessage);
      const requiredAccounts =
        dto.purpose === Purpose.REIMBURSEMENT
          ? payableAccount
            ? [payableAccount]
            : []
          : dto.purpose === Purpose.REFUND
            ? this.refundAccountIds(advance)
            : advanceAccount
              ? [advanceAccount]
              : [];
      const requiredAccount = requiredAccounts[0] ?? null;
      const requiredSide = dto.purpose === Purpose.ADVANCE_RELEASE ? 'debit' : 'credit';
      const actualSide = dto.purpose === Purpose.REIMBURSEMENT ? 'debit' : requiredSide;
      const accountTotal =
        journal?.details
          .filter((line) => line.accountId !== null && requiredAccounts.includes(line.accountId))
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
          ? money(advance.approvedAmount ?? advance.amount)
              .minus(advance.cancelledReleaseAmount)
              .minus(state.released)
          : dto.purpose === Purpose.REFUND
            ? Prisma.Decimal.max(zero(), state.advanceBalance)
            : Prisma.Decimal.max(zero(), state.payableBalance);
      if (amount.gt(limit)) throw new BadRequestException('Document exceeds the remaining Cash Advance balance.');
      const settlementSettings =
        dto.purpose === Purpose.ADVANCE_RELEASE ? null : await this.moduleSettings.getCashAdvanceSettings(companyId, advance.branchUnitId);
      const policySnapshot = advance.cashAdvanceTypeSnapshot;
      const allowPartialReturns =
        policySnapshot && typeof policySnapshot === 'object' && !Array.isArray(policySnapshot) && typeof policySnapshot.allowPartialReturns === 'boolean'
          ? policySnapshot.allowPartialReturns
          : settlementSettings?.allowPartialReturns;
      const allowExcessReimbursement =
        policySnapshot && typeof policySnapshot === 'object' && !Array.isArray(policySnapshot) && typeof policySnapshot.allowExcessReimbursement === 'boolean'
          ? policySnapshot.allowExcessReimbursement
          : settlementSettings?.allowExcessReimbursement;
      if (dto.purpose === Purpose.REFUND && !allowPartialReturns && !amount.eq(limit))
        throw new BadRequestException('Partial Cash Advance returns are disabled in Module Settings.');
      if (dto.purpose === Purpose.REIMBURSEMENT && !allowExcessReimbursement)
        throw new BadRequestException('Cash Advance reimbursements are disabled in Module Settings.');
      if (dto.purpose === Purpose.REIMBURSEMENT && amount.gt(state.postedPayableBalance))
        throw new BadRequestException(reimbursementPostingMessage(advance.partyNameSnapshot));
      if (dto.purpose !== Purpose.ADVANCE_RELEASE && state.pendingLiquidation)
        throw new BadRequestException('Post or cancel the pending Journal Voucher liquidation before settlement.');
      if (refundSettings) {
        const selectedType = state.documents.find(
          (document) => document.purpose === Purpose.REFUND && !['CANCELLED', 'DISAPPROVED'].includes(document.status),
        )?.type;
        if (!refundSettings.allowMultipleRefundDestinations && selectedType && selectedType !== dto.documentType)
          throw new BadRequestException(`This Cash Advance already uses ${selectedType} for refunds.`);
      }
      if (dto.purpose === Purpose.REFUND && !state.finalPosted) throw new BadRequestException('Post final liquidation before settlement.');
      if (dto.purpose === Purpose.REIMBURSEMENT && !state.finalPosted && (state.commitmentComplete || !state.reimbursementJournal))
        throw new BadRequestException('Post the Cash Advance liquidation before reimbursement.');
      await tx.cashAdvanceSettlementDocument.create({
        data: {
          cashAdvanceId: advance.id,
          companyId,
          purpose: dto.purpose,
          ...settlementDocumentForeignKey(dto.documentType, documentId),
        },
      });
      if (
        dto.purpose === Purpose.ADVANCE_RELEASE &&
        !state.documents.some((row) => row.purpose === Purpose.ADVANCE_RELEASE && row.effective && row.documentId !== documentId.toString())
      ) {
        const snapshot = advance.cashAdvanceTypeSnapshot;
        if (
          snapshot &&
          typeof snapshot === 'object' &&
          !Array.isArray(snapshot) &&
          snapshot.dueDateBasis === 'CASH_RELEASE' &&
          typeof snapshot.term === 'number'
        ) {
          const dueDate = new Date(doc.documentDate);
          if (snapshot.termUnit === 'MONTH' || snapshot.termUnit === 'YEAR') {
            const startDay = dueDate.getUTCDate();
            const targetMonth = dueDate.getUTCMonth() + snapshot.term * (snapshot.termUnit === 'YEAR' ? 12 : 1);
            const lastDay = new Date(Date.UTC(dueDate.getUTCFullYear(), targetMonth + 1, 0)).getUTCDate();
            dueDate.setUTCDate(1);
            dueDate.setUTCMonth(targetMonth);
            dueDate.setUTCDate(Math.min(startDay, lastDay));
          } else {
            dueDate.setTime(dueDate.getTime() + snapshot.term * (snapshot.termUnit === 'HOURS' ? 3600000 : 86400000));
          }
          await tx.cashAdvance.update({ where: { id: advance.id }, data: { liquidationDueDate: dueDate } });
        }
      }
      await this.audit(tx, user, advance.id, companyId, 'SETTLEMENT_DOCUMENT_LINKED', {
        documentType: dto.documentType,
        documentId: documentId.toString(),
        purpose: dto.purpose,
      });
      await this.autoCloseIfReconciled(tx, user, advance);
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
      if (
        amount.gt(
          money(advance.approvedAmount ?? advance.amount)
            .minus(state.released)
            .minus(advance.cancelledReleaseAmount),
        )
      )
        throw new BadRequestException('Cancelled amount exceeds unreleased commitment.');
      await tx.cashAdvance.update({ where: { id: advance.id }, data: { cancelledReleaseAmount: { increment: amount } } });
      await this.audit(tx, user, advance.id, companyId, 'RELEASE_REMAINDER_CANCELLED', { amount: amount.toFixed(2) });
      const cancelledReleaseAmount = money(advance.cancelledReleaseAmount).plus(amount);
      await this.autoCloseIfReconciled(tx, user, { ...advance, cancelledReleaseAmount });
      return { cancelledReleaseAmount: cancelledReleaseAmount.toFixed(2) };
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

type SettlementDocumentLinkRow = {
  cashVoucherId: bigint | null;
  disbursementVoucherId: bigint | null;
  officialReceiptId: bigint | null;
  acknowledgementReceiptId: bigint | null;
  collectionReceiptId: bigint | null;
};

/** The linked document's type and id, read from whichever typed foreign key is set. */
export function withSettlementDocumentRef<T extends SettlementDocumentLinkRow>(
  link: T,
): T & { documentType: 'CV' | 'DV' | 'OR' | 'AR' | 'CR'; documentId: bigint } {
  const ref: { documentType: 'CV' | 'DV' | 'OR' | 'AR' | 'CR'; documentId: bigint | null } = link.cashVoucherId
    ? { documentType: 'CV', documentId: link.cashVoucherId }
    : link.disbursementVoucherId
      ? { documentType: 'DV', documentId: link.disbursementVoucherId }
      : link.officialReceiptId
        ? { documentType: 'OR', documentId: link.officialReceiptId }
        : link.acknowledgementReceiptId
          ? { documentType: 'AR', documentId: link.acknowledgementReceiptId }
          : { documentType: 'CR', documentId: link.collectionReceiptId };
  if (ref.documentId == null) throw new Error('Cash Advance settlement document has no linked document.');
  return { ...link, documentType: ref.documentType, documentId: ref.documentId };
}

function settlementDocumentForeignKey(type: string, id: bigint) {
  switch (type) {
    case 'CV':
      return { cashVoucherId: id };
    case 'DV':
      return { disbursementVoucherId: id };
    case 'OR':
      return { officialReceiptId: id };
    case 'AR':
      return { acknowledgementReceiptId: id };
    case 'CR':
      return { collectionReceiptId: id };
    default:
      throw new BadRequestException('Unsupported settlement document type.');
  }
}
