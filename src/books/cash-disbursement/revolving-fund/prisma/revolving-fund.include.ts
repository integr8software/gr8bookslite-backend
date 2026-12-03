import { Prisma } from '#gr8neo/prisma/books';

export const RevolvingFundInclude = {
  party: true,
  project: true,
  responsibilityCenter: true,
  fund: { select: { accountingMethod: true } },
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
