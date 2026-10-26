import { Prisma } from '#gr8neo/prisma/books';

export const ProvisionalReceiptInclude = {
  details: {
    orderBy: {
      lineNumber: 'asc',
    },
  },
  payment: true,
  fromBank: true,
  party: true,
  receivableAccount: true,
} satisfies Prisma.ProvisionalReceiptInclude;
