import { Prisma } from '@prisma/client';

export const PettyCashVoucherInclude = {
  company: true,
  branchUnit: true,
  party: true,
  project: true,
  responsibilityCenter: true,
  details: {
    orderBy: { lineNumber: 'asc' },
    include: {
      party: true,
      expenseType: true,
      expenseAccount: true,
      responsibilityCenter: true,
    },
  },
} satisfies Prisma.PettyCashVoucherInclude;

export type PettyCashVoucherRecordWithRelations = Prisma.PettyCashVoucherGetPayload<{
  include: typeof PettyCashVoucherInclude;
}>;
