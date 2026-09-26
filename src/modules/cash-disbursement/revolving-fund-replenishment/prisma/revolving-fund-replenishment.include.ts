import { Prisma } from '@prisma/client';

export const RevolvingFundReplenishmentInclude = {
  company: true,
  branchUnit: true,
  party: true,
  project: true,
  responsibilityCenter: true,
  details: {
    orderBy: { lineNumber: 'asc' },
    include: {
      custodianParty: true,
      supplierParty: true,
      expenseType: true,
      expenseAccount: true,
      responsibilityCenter: true,
      vatTypeTax: true,
      ewtTax: true,
    },
  },
} satisfies Prisma.RevolvingFundReplenishmentInclude;

export type RevolvingFundReplenishmentRecordWithRelations = Prisma.RevolvingFundReplenishmentGetPayload<{
  include: typeof RevolvingFundReplenishmentInclude;
}>;
