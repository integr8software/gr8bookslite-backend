import type { JournalEntryDetail, JournalVoucher, JournalVoucherDetail, Prisma } from '#gr8neo/prisma/books';

export type JournalVoucherJournalEntry = JournalEntryDetail & {
  currencyCode: string;
  exchangeRate: Prisma.Decimal;
  particulars: string | null;
  referenceId: bigint;
  referenceNo: string | null;
  referenceType: string;
};

export type JournalVoucherBase = JournalVoucher & { details?: JournalVoucherDetail[] };

export type JournalVoucherWithEntries = JournalVoucherBase & {
  journalEntries: JournalVoucherJournalEntry[];
  totalDebit: Prisma.Decimal | number;
  totalCredit: Prisma.Decimal | number;
};

export type JournalVoucherListRow = JournalVoucherBase & {
  totalDebit: Prisma.Decimal | number;
  totalCredit: Prisma.Decimal | number;
};
