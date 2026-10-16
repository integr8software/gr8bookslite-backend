import { Prisma } from '#gr8neo/prisma/books';

export const AdvanceToSupplierInclude = {
  party: {
    select: {
      id: true,
      partyCodeNo: true,
      partyName: true,
      tradeName: true,
      firstName: true,
      lastName: true,
    },
  },
  disbursementType: {
    select: {
      id: true,
      name: true,
    },
  },
  disbursementAccount: {
    select: {
      id: true,
      accountCode: true,
      accountTitle: true,
    },
  },
} satisfies Prisma.AdvancesToSupplierInclude;

export type AdvanceToSupplierWithPayload = Prisma.AdvancesToSupplierGetPayload<{
  include: typeof AdvanceToSupplierInclude;
}>;
