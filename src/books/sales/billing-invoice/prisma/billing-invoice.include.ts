import { Prisma } from '#gr8neo/prisma/books';

export const BillingInvoiceInclude = {
  details: {
    orderBy: {
      lineNumber: 'asc',
    },
  },
  party: true,
  receivableAccount: true,
  term: true,
} satisfies Prisma.BillingInvoiceInclude;
