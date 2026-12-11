import { Prisma } from '#gr8neo/prisma/books';

export const ChartAccountInclude = {
  bankAccounts: {
    orderBy: [{ isDefault: 'desc' }, { bankName: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.ChartAccountInclude;
