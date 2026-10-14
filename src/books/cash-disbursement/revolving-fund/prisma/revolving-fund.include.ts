import { Prisma } from '@prisma/client';

export const RevolvingFundInclude = {
  company: true,
  branchUnit: true,
  party: true,
  project: true,
  responsibilityCenter: true,
  details: {
    orderBy: { lineNumber: 'asc' },
    include: {
      party: true,
      disbursementType: true,
      disbursementAccount: true,
      responsibilityCenter: true,
      vatTypeTax: true,
      atcTax: true,
    },
  },
} satisfies Prisma.RevolvingFundInclude;

export type RevolvingFundRecordWithRelations = Prisma.RevolvingFundGetPayload<{
  include: typeof RevolvingFundInclude;
}>;
