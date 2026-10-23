import { Prisma } from '#gr8neo/prisma/books';

export const BillingInclude = {
  details: {
    orderBy: {
      lineNumber: 'asc',
    },
  },
  party: true,
  receivableAccount: true,
  responsibilityCenter: true,
  term: true,
} satisfies Prisma.BillingInclude;
