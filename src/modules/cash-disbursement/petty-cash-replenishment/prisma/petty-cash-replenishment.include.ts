import { Prisma } from '@prisma/client';

export const PettyCashReplenishmentInclude = {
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
} satisfies Prisma.PettyCashReplenishmentInclude;

export type PettyCashReplenishmentRecordWithRelations = Prisma.PettyCashReplenishmentGetPayload<{
  include: typeof PettyCashReplenishmentInclude;
}>;
