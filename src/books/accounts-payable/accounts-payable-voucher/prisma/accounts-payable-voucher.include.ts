import { Prisma } from '#gr8neo/prisma/books';

export const AccountsPayableVoucherInclude = {
  creditAccount: true,
  details: {
    orderBy: {
      lineNumber: 'asc',
    },
  },
  term: true,
} satisfies Prisma.AccountsPayableVoucherInclude;
