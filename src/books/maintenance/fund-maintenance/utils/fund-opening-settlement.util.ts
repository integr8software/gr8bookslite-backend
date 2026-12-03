import { BadRequestException } from '@nestjs/common';
import { FundOpeningItemSource, Prisma } from '#gr8neo/prisma/books';

/** Journal reference types of a PCV/RF whose Release Cash posted the expense (fluctuating fund, decision 2026-12-01). */
export const FundVoucherJournalReferenceTypes = { PCV: 'PCV', RF: 'RF' } as const;
export type FundVoucherJournalReferenceType = (typeof FundVoucherJournalReferenceTypes)[keyof typeof FundVoucherJournalReferenceTypes];
export const PostedJournalStatus = 'Posted';

export type ReplenishmentSourceLine = {
  /** Normalized source voucher number of the line, or null for a line without a source voucher. */
  reference: string | null;
  /** The line names a disbursement (expense) type. */
  hasDisbursementType: boolean;
  vatAmount?: number | null;
  atcAmount?: number | null;
};

export type ReplenishmentSourceVoucher = {
  transactionNo: string;
  openingSource: FundOpeningItemSource | null;
  /** The voucher has a Posted release journal: its expense, VAT and withholding are already in the ledger. */
  expenseRecognized?: boolean;
};

/**
 * A source voucher whose expense is already booked against the fund account (decision 2026-12-01): an external opening
 * voucher, or a voucher whose Release Cash posted a journal (fluctuating fund). The actual journal decides, never the
 * fund's current accounting method, so history is not reinterpreted.
 */
export function isRecognizedSource(source: Pick<ReplenishmentSourceVoucher, 'openingSource' | 'expenseRecognized'> | null | undefined) {
  return source?.openingSource === FundOpeningItemSource.EXTERNAL || source?.expenseRecognized === true;
}

/** Ids (as strings) of the given PCV/RF vouchers that have a Posted release journal. */
export async function findPostedFundVoucherIds(
  client: Pick<Prisma.TransactionClient, 'journalEntryHeader'>,
  referenceType: FundVoucherJournalReferenceType,
  ids: bigint[],
): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const headers = await client.journalEntryHeader.findMany({
    where: { referenceType, referenceId: { in: ids }, status: PostedJournalStatus },
    select: { referenceId: true },
  });
  return new Set(headers.map((header) => header.referenceId.toString()));
}

/** Adds `expenseRecognized` to loaded source vouchers from their release journals. */
export async function withExpenseRecognition<T extends { id: bigint }>(
  client: Pick<Prisma.TransactionClient, 'journalEntryHeader'>,
  referenceType: FundVoucherJournalReferenceType,
  vouchers: T[],
): Promise<Array<T & { expenseRecognized: boolean }>> {
  const posted = await findPostedFundVoucherIds(
    client,
    referenceType,
    vouchers.map((voucher) => voucher.id),
  );
  return vouchers.map((voucher) => ({ ...voucher, expenseRecognized: posted.has(voucher.id.toString()) }));
}

/**
 * Recognized-source settlement rule (decisions 2026-12-01). A recognized voucher's expense, VAT and withholding are
 * already booked and credited to the fund account, so its replenishment line is charged to the fund account with no tax
 * (the CV/DV then debits the fund and credits cash/bank). A replenishment is either all recognized sources or none, so
 * the CV/DV that pays it is checked as one unit.
 */
export function assertOpeningSettlementLines(label: 'PCV' | 'RF', lines: ReplenishmentSourceLine[], sources: ReplenishmentSourceVoucher[]) {
  const byNo = new Map(sources.map((source) => [source.transactionNo, source]));
  const isRecognized = (line: ReplenishmentSourceLine) => (line.reference ? isRecognizedSource(byNo.get(line.reference)) : false);
  const recognized = lines.filter(isRecognized);
  if (!recognized.length) return;
  if (recognized.length !== lines.length) {
    throw new BadRequestException(
      `Some selected ${label}s are already booked (historical opening or fluctuating fund vouchers): replenish them in a separate replenishment from ${label}s whose expense is not yet booked and from lines without a ${label}.`,
    );
  }
  for (const line of recognized) {
    const source = byNo.get(line.reference!)!;
    // The server charges the line to the fund account (see historicalLineAccount); an expense type would re-book the expense.
    if (line.hasDisbursementType) {
      throw new BadRequestException(`${label} ${source.transactionNo} is already booked: its replenishment takes no disbursement type.`);
    }
    if (Number(line.vatAmount ?? 0) !== 0 || Number(line.atcAmount ?? 0) !== 0) {
      throw new BadRequestException(`${label} ${source.transactionNo} is already booked: its VAT and withholding are not replenished again.`);
    }
  }
}

export type SettlementPaymentLine = {
  accountId?: string | null;
  accountCode?: string | null;
  vatAmount?: number | null;
  atcAmount?: number | null;
  pettyCashReplenishmentId?: string | null;
  revolvingFundReplenishmentId?: string | null;
};

/**
 * The CV/DV that pays a recognized-source replenishment (all its sources are already booked) must debit the fund
 * account and carry no VAT or withholding: it only restores the fund (Dr fund account, Cr cash/bank).
 */
export function assertOpeningSettlementPayment(
  label: 'PCR' | 'RFR',
  key: 'pettyCashReplenishmentId' | 'revolvingFundReplenishmentId',
  lines: SettlementPaymentLine[] | undefined,
  replenishments: Array<{ id: bigint; transactionNo: string; isOpeningSettlement: boolean; fundAccount: { id: bigint; accountCode: string } | null }>,
) {
  const settlements = new Map(replenishments.filter((item) => item.isOpeningSettlement).map((item) => [item.id.toString(), item]));
  if (!settlements.size) return;
  for (const line of lines ?? []) {
    const source = line[key] ? settlements.get(String(line[key]).trim()) : undefined;
    if (!source) continue;
    const account = source.fundAccount;
    const isFundAccount = account && (line.accountId ? line.accountId === account.id.toString() : line.accountCode?.trim() === account.accountCode);
    if (!isFundAccount) {
      throw new BadRequestException(`${label} ${source.transactionNo} replenishes vouchers that are already booked: its payment must debit the fund account.`);
    }
    if (Number(line.vatAmount ?? 0) !== 0 || Number(line.atcAmount ?? 0) !== 0) {
      throw new BadRequestException(
        `${label} ${source.transactionNo} replenishes vouchers that are already booked: their VAT and withholding are not posted again.`,
      );
    }
  }
}

/** Account a replenishment line of a recognized source is charged to: the fund account, never an expense. */
export function historicalLineAccount(
  source:
    | {
        openingSource: FundOpeningItemSource | null;
        expenseRecognized?: boolean;
        fund: { fundAccount: { id: bigint; accountCode: string; accountTitle: string } } | null;
      }
    | null
    | undefined,
) {
  return isRecognizedSource(source) ? (source?.fund?.fundAccount ?? null) : null;
}
