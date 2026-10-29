import { Prisma } from '#gr8neo/prisma/books';

export const DisbursementVoucherInclude = {
  party: true,
  creditAccount: true,
  project: true,
  details: {
    include: {
      account: true,
      disbursementType: true,
      party: true,
      responsibilityCenter: true,
      vatTypeTax: true,
      atcTax: true,
      sourceAllocations: true,
    },
    orderBy: {
      lineNumber: 'asc' as const,
    },
  },
} satisfies Prisma.DisbursementVoucherInclude;
