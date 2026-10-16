import type { Prisma as Books } from '#gr8neo/prisma/books';
import type { Prisma as Legacy } from '@prisma/client';

/** Type-only compatibility for the existing guarded legacy seed commands.
 * No client is created or shared here. Books services supply a Books transaction;
 * legacy commands retain their original transaction and database target.
 */
export type BooksSeedTransaction = Books.TransactionClient | Legacy.TransactionClient;
export function isBooksSeedTransaction(client: BooksSeedTransaction): client is Books.TransactionClient {
  return 'booksAuditOutbox' in client;
}
