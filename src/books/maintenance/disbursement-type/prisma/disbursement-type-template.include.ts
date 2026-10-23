import type { Prisma } from '#gr8neo/prisma/books';

export const DisbursementTypeInclude = {
  expenseCoa: true,
  revenueCoa: true,
  assetCoa: true,
  accumulatedDepreciationCoa: true,
} satisfies Prisma.DefaultAccountInclude;
