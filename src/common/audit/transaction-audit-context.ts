import type { Prisma } from '#gr8neo/prisma/core';

export interface TransactionAuditRecord {
  actorUserId: number;
  companyId: number;
  entityType: string;
  entityId: string;
  action: string;
  metadata: Prisma.InputJsonObject;
  createdAt?: Date;
}

const captures = new WeakMap<object, (event: TransactionAuditRecord) => void>();

/** A transaction must be explicitly owned by the audited transaction executor. */
export async function captureTransactionAudit<T>(
  transaction: object,
  capture: (event: TransactionAuditRecord) => void,
  operation: () => Promise<T>,
): Promise<T> {
  if (captures.has(transaction)) throw new Error('Transaction audit capture is already registered.');
  captures.set(transaction, capture);
  try {
    return await operation();
  } finally {
    captures.delete(transaction);
  }
}

export function writeCapturedTransactionAudit(transaction: object, event: TransactionAuditRecord): void {
  const capture = captures.get(transaction);
  if (!capture) throw new Error('Financial audit requires the audited Books transaction executor.');
  capture(event);
}
