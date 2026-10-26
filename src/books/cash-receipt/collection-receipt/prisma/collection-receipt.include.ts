import { Prisma } from '#gr8neo/prisma/books';

export const CollectionReceiptInclude = {
  details: {
    orderBy: {
      lineNumber: 'asc',
    },
  },
  payment: true,
  fromBank: true,
  party: true,
  receivableAccount: true,
} satisfies Prisma.CollectionReceiptInclude;
