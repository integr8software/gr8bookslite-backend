import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus } from '#gr8neo/prisma/books';
import type { DisbursementTypePrismaClient } from '../types/disbursement-type.type';

// Disbursement Types link an existing posting account; they no longer generate chart accounts (decision 2026-12-11).

export async function findSelectableExpenseAccounts(companyId: number, tx: DisbursementTypePrismaClient) {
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

export async function findSelectableExpenseAccountOrThrow(companyId: number, accountId: bigint, tx: DisbursementTypePrismaClient) {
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
