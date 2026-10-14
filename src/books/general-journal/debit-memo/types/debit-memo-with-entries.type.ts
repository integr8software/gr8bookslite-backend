import type { DebitMemo, JournalEntryDetail, ProjectMaintenance } from '@prisma/client';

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
