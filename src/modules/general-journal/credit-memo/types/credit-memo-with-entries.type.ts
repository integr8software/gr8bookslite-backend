import type { CreditMemo, JournalEntryDetail, ProjectMaintenance } from '@prisma/client';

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
