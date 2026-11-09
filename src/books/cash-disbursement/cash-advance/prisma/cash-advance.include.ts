import { Prisma } from '#gr8neo/prisma/books';

export const CashAdvanceInclude = {
  party: {
    select: {
      id: true,
      partyCodeNo: true,
      partyName: true,
      tradeName: true,
      firstName: true,
      lastName: true,
      cashAdvanceLimit: true,
    },
  },
  details: { orderBy: { lineNumber: 'asc' }, include: { disbursementAccount: true, disbursementType: true } },
} satisfies Prisma.CashAdvanceInclude;

export type CashAdvanceWithPayload = Prisma.CashAdvanceGetPayload<{
  include: typeof CashAdvanceInclude;
}>;
