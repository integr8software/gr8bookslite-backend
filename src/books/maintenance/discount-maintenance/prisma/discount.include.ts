import { Prisma } from '#gr8neo/prisma/books';

export const DiscountInclude = {
  chartAccount: true,
} satisfies Prisma.DiscountInclude;
