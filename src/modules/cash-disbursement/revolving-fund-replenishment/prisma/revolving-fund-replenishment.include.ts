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
      disbursementType: true,
      disbursementAccount: true,
      responsibilityCenter: true,
      vatTypeTax: true,
      atcTax: true,
    },
  },
} satisfies Prisma.RevolvingFundReplenishmentInclude;

export type RevolvingFundReplenishmentRecordWithRelations = Prisma.RevolvingFundReplenishmentGetPayload<{
  include: typeof RevolvingFundReplenishmentInclude;
}>;
