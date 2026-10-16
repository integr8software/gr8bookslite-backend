import type { DebitMemo, JournalEntryDetail, ProjectMaintenance } from '#gr8neo/prisma/books';

export type DebitMemoJournalEntry = JournalEntryDetail & {
  currencyCode: string;
  exchangeRate: any;
  particulars: string | null;
  referenceId: bigint;
  referenceNo: string | null;
  referenceType: string;
};

export type DebitMemoWithRelations = DebitMemo & {
  project?: Pick<ProjectMaintenance, 'id' | 'projectCode' | 'projectName'> | null;
};

export type DebitMemoWithEntries = DebitMemoWithRelations & {
  journalEntries: DebitMemoJournalEntry[];
};
