import { BadRequestException } from '@nestjs/common';
import { FundOpeningItemSource, Prisma } from '#gr8neo/prisma/books';

export const FundVoucherJournalReferenceTypes = { PCV: 'PCV', RF: 'RF' } as const;
export type FundVoucherJournalReferenceType = (typeof FundVoucherJournalReferenceTypes)[keyof typeof FundVoucherJournalReferenceTypes];
export const PostedJournalStatus = 'Posted';

export type ReplenishmentSourceLine = {
  reference: string | null;
  hasDisbursementType: boolean;
  vatAmount?: number | null;
  atcAmount?: number | null;
};

export type ReplenishmentSourceVoucher = {
  transactionNo: string;
  openingSource: FundOpeningItemSource | null;
  expenseRecognized?: boolean;
};

export function isRecognizedSource(source: Pick<ReplenishmentSourceVoucher, 'openingSource' | 'expenseRecognized'> | null | undefined) {
  return source?.openingSource === FundOpeningItemSource.EXTERNAL || source?.expenseRecognized === true;
}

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
