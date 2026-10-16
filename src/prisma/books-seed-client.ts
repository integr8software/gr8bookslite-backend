import type { Prisma as Books } from '#gr8neo/prisma/books';

export type BooksSeedTransaction = Books.TransactionClient;
export function isBooksSeedTransaction(client: any): client is Books.TransactionClient {
  return true;
}
