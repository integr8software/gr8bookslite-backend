import { Prisma } from '@prisma/client';

export const PettyCashCountSheetInclude: Prisma.PettyCashCountSheetInclude = {
  denominations: {
    orderBy: { sortOrder: 'asc' },
  },
  checks: {
    orderBy: { sortOrder: 'asc' },
  },
  vouchers: {
    orderBy: { sortOrder: 'asc' },
  },
  branchUnit: true,
};

export type PettyCashCountSheetWithRelations = Prisma.PettyCashCountSheetGetPayload<{
  include: typeof PettyCashCountSheetInclude;
}>;
