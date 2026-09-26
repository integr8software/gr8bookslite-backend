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
      expenseType: true,
      expenseAccount: true,
      responsibilityCenter: true,
      vatTypeTax: true,
      ewtTax: true,
    },
  },
} satisfies Prisma.PettyCashReplenishmentInclude;

export type PettyCashReplenishmentRecordWithRelations = Prisma.PettyCashReplenishmentGetPayload<{
  include: typeof PettyCashReplenishmentInclude;
}>;
