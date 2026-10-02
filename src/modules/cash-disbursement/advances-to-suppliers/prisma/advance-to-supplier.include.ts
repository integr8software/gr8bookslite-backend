import { Prisma } from '@prisma/client';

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
  company: {
    select: {
      id: true,
      name: true,
    },
  },
} satisfies Prisma.AdvancesToSupplierInclude;

export type AdvanceToSupplierWithPayload = Prisma.AdvancesToSupplierGetPayload<{
  include: typeof AdvanceToSupplierInclude;
}>;
