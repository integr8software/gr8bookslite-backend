import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus } from '#gr8neo/prisma/books';
import type { CollectionTypePrismaClient } from '../types/collection-type.type';

// Collection Types link an existing posting account; they no longer generate chart accounts (decision 2026-12-11).

export async function findSelectableRevenueAccounts(companyId: number, tx: CollectionTypePrismaClient) {
  return tx.chartAccount.findMany({
    where: {
      companyId,
      status: ChartAccountStatus.ACTIVE,
      deletedAt: null,
      isPostingAccount: true,
    },
    select: {
      id: true,
      accountCode: true,
      accountTitle: true,
      accountType: true,
      accountNature: true,
      statementSection: true,
      description: true,
      status: true,
    },
    orderBy: [{ accountCode: 'asc' }, { id: 'asc' }],
  });
}

export async function findSelectableRevenueAccountOrThrow(companyId: number, accountId: bigint, tx: CollectionTypePrismaClient) {
  const account = await tx.chartAccount.findFirst({
    where: {
      id: accountId,
      companyId,
      status: ChartAccountStatus.ACTIVE,
      deletedAt: null,
      isPostingAccount: true,
    },
    select: { id: true },
  });

  if (!account) {
    throw new BadRequestException('Select an active posting account.');
  }

  return account;
}
