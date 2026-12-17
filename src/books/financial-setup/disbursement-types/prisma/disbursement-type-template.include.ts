import type { Prisma } from '#gr8neo/prisma/books';

export const DisbursementTypeInclude = {
  expenseCoa: true,
} satisfies Prisma.DisbursementTypeInclude;
