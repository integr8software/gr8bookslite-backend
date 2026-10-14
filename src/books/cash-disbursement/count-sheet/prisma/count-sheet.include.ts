import { Prisma } from '@prisma/client';

export const CountSheetInclude: Prisma.PettyCashCountSheetInclude = {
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

export type CountSheetWithRelations = Prisma.PettyCashCountSheetGetPayload<{
  include: typeof CountSheetInclude;
}>;
