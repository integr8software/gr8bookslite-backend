import type { CreditMemo, JournalEntryDetail, ProjectMaintenance } from '#gr8neo/prisma/books';

export type CreditMemoJournalEntry = JournalEntryDetail & {
  currencyCode: string;
  exchangeRate: any;
  particulars: string | null;
  referenceId: bigint;
  referenceNo: string | null;
  referenceType: string;
};

export type CreditMemoWithRelations = CreditMemo & {
  project?: Pick<ProjectMaintenance, 'id' | 'projectCode' | 'projectName'> | null;
};

export type CreditMemoWithEntries = CreditMemoWithRelations & {
  journalEntries: CreditMemoJournalEntry[];
};
