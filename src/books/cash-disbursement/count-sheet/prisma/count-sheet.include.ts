import { Prisma } from '#gr8neo/prisma/books';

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
};

export type CountSheetWithRelations = Prisma.PettyCashCountSheetGetPayload<{
  include: typeof CountSheetInclude;
}>;
