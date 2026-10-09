import { Prisma } from '@prisma/client';

export const DisbursementVoucherInclude = {
  company: true,
  branchUnit: true,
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
    },
    orderBy: {
      lineNumber: 'asc' as const,
    },
  },
} satisfies Prisma.DisbursementVoucherInclude;
