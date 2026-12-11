import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AcknowledgementReceiptStatus,
  CashVoucherStatus,
  CollectionReceiptStatus,
  DisbursementVoucherStatus,
  FundClassification,
  FundOpeningStatus,
  JournalVoucherStatus,
  OfficialReceiptStatus,
  PettyCashReplenishmentStatus,
  PettyCashVoucherStatus,
  Prisma,
  RevolvingFundReplenishmentStatus,
  RevolvingFundStatus,
} from '#gr8neo/prisma/books';
import { getCopiedDetailPayableAmount } from '../../../../common/utils/copy-from.util';
import { endOfManilaDay } from '../../../../common/utils/date.util';
import { roundMoney } from '../../../../common/utils/money.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import {
  getCashVoucherReceivedAt,
  getDisbursementVoucherEncashedAt,
  getDisbursementVoucherReceivedAt,
  isReceivedBy,
} from '../../../cash-disbursements/cash-voucher/utils/payment-voucher-receipt.util';

type ReadClient = Pick<
  Prisma.TransactionClient,
  | 'fund'
  | 'fundOpening'
  | 'cashVoucher'
  | 'disbursementVoucher'
  | 'cashVoucherDetail'
  | 'disbursementVoucherDetail'
  | 'pettyCashVoucher'
  | 'revolvingFund'
  | 'pettyCashReplenishment'
  | 'revolvingFundReplenishment'
  | 'officialReceipt'
  | 'collectionReceipt'
  | 'acknowledgementReceipt'
  | 'journalVoucher'
  | 'journalEntryDetail'
  | 'pcfRfCountSheet'
>;

/** The document behind a fund movement (fund history and audit display). */
export type FundDocumentRef = { module: string; id: string; documentNo: string; status: string; date: Date | null; description?: string };
/** One payment into the fund (funding or a replenishment line) and when the custodian received it. */
/** `encashedAt`: when a received check became spendable cash (left out = spendable when received). */
export type FundReceipt = { amount: number; receivedAt: Date | null; encashedAt?: Date | null; sourceId?: string; document?: FundDocumentRef };
/** One expenditure voucher paid from the fund. */
export type FundSpend = { amount: number; releasedAt: Date | null; isApproved: boolean; document?: FundDocumentRef };
/** One replenishment request of the fund. */
export type FundReplenishment = { id: string; amount: number; isOpen: boolean };

export type FundBalanceInput = {
  funding: FundReceipt[];
  spend: FundSpend[];
  replenishmentReceipts: FundReceipt[];
  replenishments: FundReplenishment[];
  /** Fund returns (OR/AR/CR Copy From Fund). Amount = net credit to the fund account; received when posted. */
  returns?: FundReceipt[];
  /** Count Sheet settlement documents. Signed amount = debit - credit on the fund account; effective when posted. */
  adjustments?: FundReceipt[];
  /** Recognized overage kept by an authorized funding adjustment: raises the allocation, moves no cash. */
  retentions?: FundReceipt[];
  closedAt?: Date | null;
  asOf: Date;
};

export type FundBalance = {
  /** Approved allocation actually received by the custodian (establishment + increases - posted returns). */
  authorizedAmount: number;
  settlementAdjustmentAmount: number;
  /** Recognized overage neither returned nor retained: held in the fund pending disposition, never spendable. */
  excessCashAmount: number;
  /** Released funding or replenishment checks not yet encashed: held by the custodian, never spendable. */
  unencashedCheckAmount: number;
  /** Funding vouchers prepared, approved or posted but not yet received. */
  pendingFundingAmount: number;
  /** Return receipts prepared or awaiting approval (not yet posted). */
  pendingReturnAmount: number;
  /** Cash the custodian should hold: authorized + received replenishment - released vouchers + settlement adjustments. */
  expectedCashAmount: number;
  /** Approved vouchers whose cash is not released yet. */
  reservedAmount: number;
  /** Expected cash less reservations, excess pending disposition and unencashed checks. */
  availableAmount: number;
  /** Released vouchers not yet covered by received replenishment. */
  outstandingPaidAmount: number;
  /** Open replenishment requests not yet received. A subset of the outstanding paid amount, never added to it. */
  pendingReplenishmentAmount: number;
  /** Replenishment received per replenishment id. */
  receivedByReplenishment: Map<string, number>;
};

/**
 * When a voucher's cash left the fund. An opening voucher (adopted or external) was paid before the fund was set up:
 * it counts from the opening cutoff, never earlier, so it never reduces cash the opening did not yet hold.
 */
export function getFundSpendAt(voucher: { releasedAt: Date | null; openingSource?: string | null; fundOpening?: { openingCutoffAt: Date } | null }) {
  const cutoff = voucher.openingSource ? voucher.fundOpening?.openingCutoffAt : null;
  if (!voucher.releasedAt || !cutoff) return voucher.releasedAt;
  return voucher.releasedAt > cutoff ? voucher.releasedAt : cutoff;
}

const sum = (values: number[]) => roundMoney(values.reduce((total, value) => total + value, 0));

/**
 * Fund balance as of a cutoff (decision 2026-11-28). Only real cash movements count: received funding, released
 * vouchers, received replenishment, posted returns and posted settlement documents. Approval, posting a DV with
 * unreleased checks, or creating a replenishment never moves cash.
 */
export function summarizeFundBalance(input: FundBalanceInput): FundBalance {
  const { asOf } = input;
  const returns = input.returns ?? [];
  const receivedFunding = sum(input.funding.filter((item) => isReceivedBy(item.receivedAt, asOf)).map((item) => item.amount));
  const pendingFundingAmount = sum(input.funding.filter((item) => !isReceivedBy(item.receivedAt, asOf)).map((item) => item.amount));
  const returnedAmount = sum(returns.filter((item) => isReceivedBy(item.receivedAt, asOf)).map((item) => item.amount));
  const pendingReturnAmount = sum(returns.filter((item) => !isReceivedBy(item.receivedAt, asOf)).map((item) => item.amount));
  const adjustmentAmount = sum((input.adjustments ?? []).filter((item) => isReceivedBy(item.receivedAt, asOf)).map((item) => item.amount));
  const retainedAmount = sum((input.retentions ?? []).filter((item) => isReceivedBy(item.receivedAt, asOf)).map((item) => item.amount));
  // A check counts as cash for the whole Manila day it cleared, so a clearing time later that day still frees it.
  const clearedBy = endOfManilaDay(asOf);
  const unencashedCheckAmount = sum(
    [...input.funding, ...input.replenishmentReceipts]
      .filter((item) => isReceivedBy(item.receivedAt, asOf) && item.encashedAt !== undefined && !isReceivedBy(item.encashedAt, clearedBy))
      .map((item) => item.amount),
  );
  const releasedSpend = sum(input.spend.filter((item) => isReceivedBy(item.releasedAt, asOf)).map((item) => item.amount));
  const reservedAmount = sum(input.spend.filter((item) => item.isApproved && !isReceivedBy(item.releasedAt, asOf)).map((item) => item.amount));

  const receivedByReplenishment = new Map<string, number>();
  for (const receipt of input.replenishmentReceipts) {
    if (!receipt.sourceId || !isReceivedBy(receipt.receivedAt, asOf)) continue;
    receivedByReplenishment.set(receipt.sourceId, roundMoney((receivedByReplenishment.get(receipt.sourceId) ?? 0) + receipt.amount));
  }
  const replenishmentReceived = sum([...receivedByReplenishment.values()]);
  const pendingReplenishmentAmount = sum(
    input.replenishments.filter((item) => item.isOpen).map((item) => Math.max(0, roundMoney(item.amount - (receivedByReplenishment.get(item.id) ?? 0)))),
  );
  // A retention moves recognized excess into the allocation, so it is taken back out of the adjustments (no cash counted twice).
  const authorizedAmount = roundMoney(receivedFunding - returnedAmount + retainedAmount);
  const expectedCashAmount = roundMoney(authorizedAmount + replenishmentReceived - releasedSpend + adjustmentAmount - retainedAmount);
  const excessCashAmount = Math.max(0, roundMoney(adjustmentAmount - retainedAmount));
  return {
    authorizedAmount: input.closedAt && input.closedAt <= asOf ? 0 : authorizedAmount,
    // Net of retentions: a count reconciles against the raised allocation plus only the excess still pending.
    settlementAdjustmentAmount: roundMoney(adjustmentAmount - retainedAmount),
    excessCashAmount,
    unencashedCheckAmount,
    pendingFundingAmount,
    pendingReturnAmount,
    expectedCashAmount,
    reservedAmount,
    // Decision 2026-12-02: excess pending disposition and checks not yet encashed stay in expected cash but are never spendable.
    availableAmount: roundMoney(expectedCashAmount - reservedAmount - excessCashAmount - unencashedCheckAmount),
    outstandingPaidAmount: Math.max(0, roundMoney(releasedSpend - replenishmentReceived)),
    pendingReplenishmentAmount,
    receivedByReplenishment,
  };
}

export type FundMovementType = 'FUNDING' | 'SPEND' | 'REPLENISHMENT' | 'RETURN' | 'ADJUSTMENT';
/** One cash movement of the fund, for the fund history (only movements that happened). */
export type FundMovement = { type: FundMovementType; at: Date; cashIn: number; cashOut: number; document: FundDocumentRef | null };

/** Cash movements that happened by `asOf`, oldest first. Pending documents are not movements. */
export function listFundMovements(input: FundBalanceInput): FundMovement[] {
  const movements: FundMovement[] = [];
  const add = (type: FundMovementType, at: Date | null, signed: number, document?: FundDocumentRef) => {
    if (!isReceivedBy(at, input.asOf) || !at || signed === 0) return;
    movements.push({ type, at, cashIn: signed > 0 ? roundMoney(signed) : 0, cashOut: signed < 0 ? roundMoney(-signed) : 0, document: document ?? null });
  };
  for (const item of input.funding) add('FUNDING', item.receivedAt, item.amount, item.document);
  for (const item of input.spend) add('SPEND', item.releasedAt, -item.amount, item.document);
  for (const item of input.replenishmentReceipts) add('REPLENISHMENT', item.receivedAt, item.amount, item.document);
  for (const item of input.returns ?? []) add('RETURN', item.receivedAt, -item.amount, item.document);
  for (const item of input.adjustments ?? []) add('ADJUSTMENT', item.receivedAt, item.amount, item.document);
  return movements.sort((a, b) => a.at.getTime() - b.at.getTime());
}

const LiveCashVoucherStatuses = [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED];
const LiveDisbursementVoucherStatuses = [
  DisbursementVoucherStatus.DRAFT,
  DisbursementVoucherStatus.FOR_APPROVAL,
  DisbursementVoucherStatus.POSTED,
  DisbursementVoucherStatus.CLOSED,
];
/** Receipt statuses that still hold a fund return or settlement (a cancelled or disapproved one frees it). */
export const LiveReceiptStatuses = {
  OR: [OfficialReceiptStatus.DRAFT, OfficialReceiptStatus.FOR_APPROVAL, OfficialReceiptStatus.POSTED],
  CR: [CollectionReceiptStatus.DRAFT, CollectionReceiptStatus.FOR_APPROVAL, CollectionReceiptStatus.POSTED],
  AR: [AcknowledgementReceiptStatus.DRAFT, AcknowledgementReceiptStatus.FOR_APPROVAL, AcknowledgementReceiptStatus.POSTED],
} as const;
export const LiveJournalVoucherStatuses = [JournalVoucherStatus.DRAFT, JournalVoucherStatus.FOR_APPROVAL, JournalVoucherStatus.POSTED];
export type FundReceiptType = keyof typeof LiveReceiptStatuses;
/** Documents that can return fund cash (receipts) or settle a count sheet variance (receipts and JV). */
export type FundLinkedDocumentType = FundReceiptType | 'JV';
export const FundReceiptModules: Record<FundLinkedDocumentType, string> = {
  OR: 'Official Receipt',
  CR: 'Collection Receipt',
  AR: 'Acknowledgement Receipt',
  JV: 'Journal Voucher',
};

const PaidPaymentStatuses = {
  cash: [CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED],
  disbursement: [DisbursementVoucherStatus.POSTED, DisbursementVoucherStatus.CLOSED],
};
const CheckFields = {
  status: true,
  postedAt: true,
  amount: true,
  documentDate: true,
  creditAccountId: true,
  partyNameSnapshot: true,
  paymentDetails: true,
  details: { select: { accountId: true, checkNo: true, checkDate: true, credit: true, debit: true, netPayableAmount: true, partyNameSnapshot: true } },
  checkReleases: { select: { checkNo: true, status: true, releasedAt: true, clearedAt: true } },
} as const;
const lineAmount = (line: { grossAmount: Prisma.Decimal; netPayableAmount: Prisma.Decimal; debit: Prisma.Decimal }) =>
  getCopiedDetailPayableAmount({ disburseAmount: Number(line.netPayableAmount), debit: Number(line.debit), grossAmount: Number(line.grossAmount) });
const ReceiptFields = {
  id: true,
  transactionNo: true,
  status: true,
  postedAt: true,
  documentDate: true,
  fundReturnPurpose: true,
  pcfRfCountSheetId: true,
} as const;
const isPosted = (status: string) => status === 'POSTED';

@Injectable()
export class FundBalanceService {
  constructor(private readonly prismaProvider: BooksPrismaService) {}

  /** Serializes everything that moves one fund's cash until the transaction ends (row lock on the fund). */
  async lockFund(tx: Prisma.TransactionClient, fundId: bigint) {
    // Writing the fund row locks it until commit, so the next request waits and then reads the committed balance.
    await tx.fund.update({ where: { id: fundId }, data: { updatedAt: new Date() } });
  }

  /**
   * Re-derives the fund's current balance and stores it on the fund (the list reads this cache).
   * Call inside every transaction that moves the fund's cash; returns the fresh balance.
   */
  async refreshSnapshot(tx: Prisma.TransactionClient, companyId: number, fundId: bigint): Promise<FundBalance> {
    await this.lockFund(tx, fundId);
    const balance = await this.getBalance(companyId, fundId, { client: tx });
    await tx.fund.update({
      where: { id: fundId },
      data: {
        authorizedAmount: new Prisma.Decimal(balance.authorizedAmount),
        expectedCashAmount: new Prisma.Decimal(balance.expectedCashAmount),
        reservedAmount: new Prisma.Decimal(balance.reservedAmount),
        availableAmount: new Prisma.Decimal(balance.availableAmount),
        outstandingPaidAmount: new Prisma.Decimal(balance.outstandingPaidAmount),
        pendingReplenishmentAmount: new Prisma.Decimal(balance.pendingReplenishmentAmount),
        balanceRefreshedAt: new Date(),
      },
    });
    return balance;
  }

  /** Balance of one fund as of `asOf` (default now). Pass `client` to read inside a transaction. */
  async getBalance(companyId: number, fundId: bigint, options: { asOf?: Date; client?: ReadClient } = {}): Promise<FundBalance> {
    return summarizeFundBalance(await this.loadInputs(companyId, fundId, options));
  }

  /** Cash movements of one fund up to `asOf` (default now), oldest first. */
  async getMovements(companyId: number, fundId: bigint, options: { asOf?: Date; client?: ReadClient } = {}): Promise<FundMovement[]> {
    return listFundMovements(await this.loadInputs(companyId, fundId, options));
  }

  private async loadInputs(companyId: number, fundId: bigint, options: { asOf?: Date; client?: ReadClient }): Promise<FundBalanceInput> {
    const client = options.client ?? this.prismaProvider.persistence;
    const fund = await client.fund.findFirst({
      where: { id: fundId, companyId, deletedAt: null },
      select: { id: true, classification: true, fundAccountId: true, closedAt: true },
    });
    if (!fund) throw new NotFoundException('Fund not found.');
    const isPettyCash = fund.classification === FundClassification.PETTY_CASH;
    const spendModule = isPettyCash ? 'Petty Cash Voucher' : 'Revolving Fund';
    const voucherFields = { id: true, transactionNo: true, documentDate: true, fundSourcePurpose: true } as const;
    const spendFields = {
      id: true,
      transactionNo: true,
      documentDate: true,
      amount: true,
      status: true,
      releasedAt: true,
      openingSource: true,
      fundOpening: { select: { openingCutoffAt: true } },
    } as const;
    const replenishmentFields = { id: true, amount: true, status: true } as const;

    const [openings, cashFunding, disbursementFunding, spend, replenishments, returns, adjustments] = await Promise.all([
      // An approved Existing Fund opening is the fund's funding at its cutoff (decision 2026-12-01).
      client.fundOpening.findMany({
        where: { companyId, fundId, status: FundOpeningStatus.APPROVED },
        select: { id: true, transactionNo: true, status: true, openingCutoffAt: true, authorizedAmount: true },
      }),
      client.cashVoucher.findMany({
        where: { companyId, fundId, deletedAt: null, status: { in: LiveCashVoucherStatuses } },
        select: { ...voucherFields, amount: true, status: true, postedAt: true, releasedAt: true },
      }),
      client.disbursementVoucher.findMany({
        where: { companyId, fundId, deletedAt: null, status: { in: LiveDisbursementVoucherStatuses } },
        select: { ...CheckFields, ...voucherFields },
      }),
      isPettyCash
        ? client.pettyCashVoucher.findMany({
            where: { companyId, fundId, deletedAt: null, status: { in: [PettyCashVoucherStatus.APPROVED, PettyCashVoucherStatus.CLOSED] } },
            select: spendFields,
          })
        : client.revolvingFund.findMany({
            where: { companyId, fundId, deletedAt: null, status: { in: [RevolvingFundStatus.APPROVED, RevolvingFundStatus.CLOSED] } },
            select: spendFields,
          }),
      isPettyCash
        ? client.pettyCashReplenishment.findMany({
            where: { companyId, fundId, deletedAt: null, status: { in: [PettyCashReplenishmentStatus.APPROVED, PettyCashReplenishmentStatus.CLOSED] } },
            select: replenishmentFields,
          })
        : client.revolvingFundReplenishment.findMany({
            where: { companyId, fundId, deletedAt: null, status: { in: [RevolvingFundReplenishmentStatus.APPROVED, RevolvingFundReplenishmentStatus.CLOSED] } },
            select: replenishmentFields,
          }),
      this.findFundReturns(client, companyId, fund.id, fund.fundAccountId),
      this.findSettlementAdjustments(client, companyId, fund.id, fund.fundAccountId),
    ]);
    const retentions = await client.pcfRfCountSheet.findMany({
      where: { companyId, fundId, deletedAt: null, status: 'APPROVED', retainedExcessAmount: { gt: 0 } },
      select: { id: true, sheetNo: true, status: true, countDate: true, retainedExcessAmount: true, retainedAt: true },
    });

    const replenishmentReceipts = await this.findReplenishmentReceipts(
      client,
      companyId,
      isPettyCash ? 'pettyCashReplenishmentId' : 'revolvingFundReplenishmentId',
      replenishments.map((item) => item.id),
    );
    const purposeLabel = (purpose: string | null) => (purpose === 'ESTABLISHMENT' ? 'Fund establishment' : 'Fund increase');

    return {
      asOf: options.asOf ?? new Date(),
      closedAt: fund.closedAt,
      funding: [
        ...openings.map((opening) => ({
          amount: Number(opening.authorizedAmount),
          receivedAt: opening.openingCutoffAt,
          document: {
            module: 'Fund Opening',
            id: opening.id.toString(),
            documentNo: opening.transactionNo,
            status: opening.status,
            date: opening.openingCutoffAt,
            description: 'Existing fund opening',
          },
        })),
        ...cashFunding.map((voucher) => ({
          amount: Number(voucher.amount),
          receivedAt: getCashVoucherReceivedAt(voucher),
          document: {
            module: 'Cash Voucher',
            id: voucher.id.toString(),
            documentNo: voucher.transactionNo,
            status: voucher.status,
            date: voucher.documentDate,
            description: purposeLabel(voucher.fundSourcePurpose),
          },
        })),
        ...disbursementFunding.map((voucher) => ({
          amount: Number(voucher.amount),
          receivedAt: getDisbursementVoucherReceivedAt(voucher),
          encashedAt: getDisbursementVoucherEncashedAt(voucher),
          document: {
            module: 'Disbursement Voucher',
            id: voucher.id.toString(),
            documentNo: voucher.transactionNo,
            status: voucher.status,
            date: voucher.documentDate,
            description: purposeLabel(voucher.fundSourcePurpose),
          },
        })),
      ],
      spend: spend.map((voucher) => ({
        amount: Number(voucher.amount),
        releasedAt: getFundSpendAt(voucher),
        isApproved: voucher.status === 'APPROVED',
        document: {
          module: spendModule,
          id: voucher.id.toString(),
          documentNo: voucher.transactionNo,
          status: voucher.status,
          date: voucher.documentDate,
          description: voucher.openingSource ? 'Outstanding at fund opening' : 'Cash released',
        },
      })),
      replenishmentReceipts,
      replenishments: replenishments.map((item) => ({ id: item.id.toString(), amount: Number(item.amount), isOpen: item.status === 'APPROVED' })),
      returns,
      adjustments,
      retentions: retentions.map((sheet) => ({
        amount: Number(sheet.retainedExcessAmount),
        receivedAt: sheet.retainedAt,
        document: {
          module: 'PCF/RF Count Sheet',
          id: sheet.id.toString(),
          documentNo: sheet.sheetNo,
          status: sheet.status,
          date: sheet.countDate,
          description: 'Excess retained in the fund',
        },
      })),
    };
  }

  /** Paid CV/DV lines that copied from the fund's replenishments, with the time the custodian received them. */
  async findReplenishmentReceipts(
    client: Pick<ReadClient, 'cashVoucherDetail' | 'disbursementVoucherDetail'>,
    companyId: number,
    key: 'pettyCashReplenishmentId' | 'revolvingFundReplenishmentId',
    replenishmentIds: bigint[],
  ): Promise<FundReceipt[]> {
    if (!replenishmentIds.length) return [];
    const lineFields = { grossAmount: true, netPayableAmount: true, debit: true, pettyCashReplenishmentId: true, revolvingFundReplenishmentId: true } as const;
    const docFields = { id: true, transactionNo: true, documentDate: true } as const;
    const [cashLines, disbursementLines] = await Promise.all([
      client.cashVoucherDetail.findMany({
        where: { companyId, [key]: { in: replenishmentIds }, voucher: { deletedAt: null, status: { in: PaidPaymentStatuses.cash } } },
        select: { ...lineFields, voucher: { select: { status: true, postedAt: true, releasedAt: true, ...docFields } } },
      }),
      client.disbursementVoucherDetail.findMany({
        where: { companyId, [key]: { in: replenishmentIds }, voucher: { deletedAt: null, status: { in: PaidPaymentStatuses.disbursement } } },
        select: { ...lineFields, voucher: { select: { ...CheckFields, ...docFields } } },
      }),
    ]);
    const description = 'Replenishment received';
    return [
      ...cashLines.map((line) => ({
        amount: lineAmount(line),
        receivedAt: getCashVoucherReceivedAt(line.voucher),
        sourceId: line[key]?.toString(),
        document: {
          module: 'Cash Voucher',
          id: line.voucher.id.toString(),
          documentNo: line.voucher.transactionNo,
          status: line.voucher.status,
          date: line.voucher.documentDate,
          description,
        },
      })),
      ...disbursementLines.map((line) => ({
        amount: lineAmount(line),
        receivedAt: getDisbursementVoucherReceivedAt(line.voucher),
        encashedAt: getDisbursementVoucherEncashedAt(line.voucher),
        sourceId: line[key]?.toString(),
        document: {
          module: 'Disbursement Voucher',
          id: line.voucher.id.toString(),
          documentNo: line.voucher.transactionNo,
          status: line.voucher.status,
          date: line.voucher.documentDate,
          description,
        },
      })),
    ];
  }

  /**
   * Net effect (debit - credit) of each document's journal lines on one account, keyed `${type}:${id}`.
   * Receipts keep their journal under JournalEntryHeader (referenceType OR/CR/AR) from the first save; a JV
   * (referenceType JV) only once it is submitted (a draft JV keeps its lines as draftLines JSON).
   */
  async documentAccountEffects(
    client: Pick<ReadClient, 'journalEntryDetail'>,
    companyId: number,
    accountId: bigint,
    refs: Array<{ type: FundLinkedDocumentType; id: bigint }>,
  ) {
    const effects = new Map<string, number>();
    if (!refs.length) return effects;
    const types = [...new Set(refs.map((ref) => ref.type))];
    for (const type of types) {
      const ids = refs.filter((ref) => ref.type === type).map((ref) => ref.id);
      const lines = await client.journalEntryDetail.findMany({
        where: { companyId, accountId, journalEntryHeader: { referenceType: type, referenceId: { in: ids } } },
        select: { debit: true, credit: true, journalEntryHeader: { select: { referenceId: true } } },
      });
      for (const line of lines) {
        const key = `${type}:${line.journalEntryHeader.referenceId.toString()}`;
        effects.set(key, roundMoney((effects.get(key) ?? 0) + Number(line.debit) - Number(line.credit)));
      }
    }
    return effects;
  }

  /** Live fund-return receipts. Amount = net credit to the fund account; received when the receipt is posted. */
  private async findFundReturns(client: ReadClient, companyId: number, fundId: bigint, fundAccountId: bigint): Promise<FundReceipt[]> {
    const where = { companyId, fundId, deletedAt: null };
    const [officialReceipts, collectionReceipts, acknowledgementReceipts] = await Promise.all([
      client.officialReceipt.findMany({ where: { ...where, status: { in: [...LiveReceiptStatuses.OR] } }, select: ReceiptFields }),
      client.collectionReceipt.findMany({ where: { ...where, status: { in: [...LiveReceiptStatuses.CR] } }, select: ReceiptFields }),
      client.acknowledgementReceipt.findMany({ where: { ...where, status: { in: [...LiveReceiptStatuses.AR] } }, select: ReceiptFields }),
    ]);
    const receipts = [
      ...officialReceipts.map((row) => ({ type: 'OR' as const, row })),
      ...collectionReceipts.map((row) => ({ type: 'CR' as const, row })),
      ...acknowledgementReceipts.map((row) => ({ type: 'AR' as const, row })),
    ];
    if (!receipts.length) return [];
    const effects = await this.documentAccountEffects(
      client,
      companyId,
      fundAccountId,
      receipts.map(({ type, row }) => ({ type, id: row.id })),
    );
    return receipts.map(({ type, row }) => ({
      amount: roundMoney(-(effects.get(`${type}:${row.id.toString()}`) ?? 0)),
      receivedAt: isPosted(row.status) ? row.postedAt : null,
      document: {
        module: FundReceiptModules[type],
        id: row.id.toString(),
        documentNo: row.transactionNo,
        status: row.status,
        date: row.documentDate,
        description: row.fundReturnPurpose === 'CLOSURE' ? 'Closure return' : 'Fund decrease return',
      },
    }));
  }

  /** Posted settlement documents of the fund's count sheets. Signed amount = debit - credit on the fund account. */
  private async findSettlementAdjustments(client: ReadClient, companyId: number, fundId: bigint, fundAccountId: bigint): Promise<FundReceipt[]> {
    const where = { companyId, pcfRfCountSheet: { fundId }, status: 'POSTED' as const };
    const [officialReceipts, collectionReceipts, acknowledgementReceipts, journalVouchers] = await Promise.all([
      client.officialReceipt.findMany({ where: { ...where, deletedAt: null }, select: ReceiptFields }),
      client.collectionReceipt.findMany({ where: { ...where, deletedAt: null }, select: ReceiptFields }),
      client.acknowledgementReceipt.findMany({ where: { ...where, deletedAt: null }, select: ReceiptFields }),
      client.journalVoucher.findMany({ where, select: { id: true, transactionNo: true, status: true, postedAt: true, documentDate: true } }),
    ]);
    const documents = [
      ...officialReceipts.map((row) => ({ type: 'OR' as const, row })),
      ...collectionReceipts.map((row) => ({ type: 'CR' as const, row })),
      ...acknowledgementReceipts.map((row) => ({ type: 'AR' as const, row })),
      ...journalVouchers.map((row) => ({ type: 'JV' as const, row })),
    ];
    const effects = await this.documentAccountEffects(
      client,
      companyId,
      fundAccountId,
      documents.map(({ type, row }) => ({ type, id: row.id })),
    );
    const description = 'Count sheet settlement';
    return documents.map(({ type, row }) => ({
      amount: effects.get(`${type}:${row.id.toString()}`) ?? 0,
      receivedAt: row.postedAt,
      document: {
        module: FundReceiptModules[type],
        id: row.id.toString(),
        documentNo: row.transactionNo,
        status: row.status,
        date: row.documentDate,
        description,
      },
    }));
  }
}
