import type { Prisma, TransactionNumberSequence } from '#gr8neo/prisma/books';

// Scalar-only capabilities keep guarded legacy seed commands compatible without
// exposing Core relations through the independent Books client.
type SequenceWhere = { id?: { in: number[] }; branchUnitId?: number | { in: number[] }; moduleId?: number; status?: TransactionNumberSequence['status'] };
export interface TransactionNumberWriteClient {
  $executeRaw(query: Prisma.Sql): Promise<number>;
  transactionNumberSequence: {
    findFirst(args: { where: SequenceWhere }): PromiseLike<TransactionNumberSequence | null>;
    findMany(args: { where: SequenceWhere }): PromiseLike<TransactionNumberSequence[]>;
    findUnique(args: { where: { moduleId_branchUnitId: { moduleId: number; branchUnitId: number } } }): PromiseLike<TransactionNumberSequence | null>;
    count(args: { where: SequenceWhere }): PromiseLike<number>;
    updateMany(args: { where: SequenceWhere; data: { currentNumber?: number; temporaryCurrentNumber?: number } }): PromiseLike<{ count: number }>;
    createMany(args: { data: Prisma.TransactionNumberSequenceCreateManyInput[]; skipDuplicates: boolean }): PromiseLike<{ count: number }>;
  };
}
export interface TransactionNumberReferences {
  module(code: string): PromiseLike<{ id: number } | null>;
  units(companyId: number, activeOnly: boolean): PromiseLike<Array<{ id: number }>>;
  branch(companyId: number, branchUnitId: number): PromiseLike<{ id: number } | null>;
}

export type TransactionNumberScope = 'all' | 'branch';

export type TransactionNumberSequenceWithModule = TransactionNumberSequence & { module: { code: string } };

export type TransactionNumberContext = {
  branchUnitId: number;
  companyId: number;
  moduleCode: string;
};

export type GenerateTemporaryTransactionNumberOptions = TransactionNumberContext & {
  isUsed?: TransactionNumberIssueCheck;
};

export type TransactionNumberFallbackOptions = {
  createDefaultIfMissing?: boolean;
};

export type TransactionNumberIssueContext = TransactionNumberContext & {
  scope: TransactionNumberScope;
};

export type TransactionNumberIssueCheck = (transactionNumber: string, context: TransactionNumberIssueContext) => Promise<boolean>;

export type ResolveTransactionNumberOptions = TransactionNumberContext &
  TransactionNumberFallbackOptions & {
    isIssued?: TransactionNumberIssueCheck;
    requestedTransactionNumber?: string | null;
  };

export type SuggestTransactionNumberOptions = TransactionNumberContext &
  TransactionNumberFallbackOptions & {
    isIssued?: TransactionNumberIssueCheck;
  };
