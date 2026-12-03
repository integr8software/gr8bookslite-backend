import { Prisma } from '#gr8neo/prisma/books';

export const PettyCashVoucherInclude = {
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
} satisfies Prisma.PettyCashVoucherInclude;

export type PettyCashVoucherRecordWithRelations = Prisma.PettyCashVoucherGetPayload<{
  include: typeof PettyCashVoucherInclude;
}>;
