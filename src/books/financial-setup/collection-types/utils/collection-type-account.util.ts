import { BadRequestException } from '@nestjs/common';
import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType, DefaultAccountTemplateType, Prisma } from '#gr8neo/prisma/books';
import { generateNextAccountCodeFromSiblings } from '../../chart-of-accounts/utils/chart-account-code.util';
import {
  findSystemAccountGroupOrThrow,
  mergeAccountGroupTags,
  SystemAccountGroups,
  SystemAccountGroupTags,
} from '../../chart-of-accounts/utils/system-account-groups.util';
import type { CollectionTypeParentRole, CollectionTypePrismaClient, GeneratedAccountRequest } from '../types/collection-type.type';

export function getDefaultAccountParentDefinition(role: CollectionTypeParentRole) {
  if (role === 'REVENUE_PARENT') {
    return SystemAccountGroups.defaultAccount.revenueParent;
  }

  return SystemAccountGroups.defaultAccount.revenueParent;
}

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

export async function generateNextAccountCode(
  companyId: number,
  parentAccountId: bigint,
  parentAccountCode: string,
  accountLevel: ChartAccountLevel,
  tx: CollectionTypePrismaClient,
) {
  const siblings = await tx.chartAccount.findMany({
    where: {
      companyId,
      parentAccountId,
      accountLevel,
    },
    select: { accountCode: true },
    orderBy: { accountCode: 'asc' },
  });

  return generateNextAccountCodeFromSiblings({
    parentCode: parentAccountCode,
    accountLevel,
    siblingCodes: siblings.map((sibling) => sibling.accountCode),
  });
}

export async function findMappedParentOrThrow(companyId: number, accountRole: CollectionTypeParentRole, tx: CollectionTypePrismaClient) {
  const definition = getDefaultAccountParentDefinition(accountRole);

  return findSystemAccountGroupOrThrow(tx, companyId, definition);
}

export async function createGeneratedChartAccount({
  companyId,
  role,
  title,
  accountType,
  accountNature,
  accountGroup,
  accountLevel,
  isPostingAccount,
  status,
  tx,
  userId,
  parentAccount: providedParentAccount,
}: GeneratedAccountRequest & {
  companyId: number;
  status: ChartAccountStatus;
  tx: Prisma.TransactionClient;
  userId: number;
  parentAccount?: {
    id: bigint;
    accountCode: string;
  };
}) {
  const parentAccount = providedParentAccount ?? (await findMappedParentOrThrow(companyId, role, tx));
  const accountCode = await generateNextAccountCode(companyId, parentAccount.id, parentAccount.accountCode, accountLevel, tx);

  return tx.chartAccount.create({
    data: {
      companyId,
      parentAccountId: parentAccount.id,
      accountCode,
      accountTitle: title,
      accountLevel,
      accountType,
      accountNature,
      accountGroup: mergeAccountGroupTags(accountGroup),
      isPostingAccount,
      status,
      deletedAt: status === ChartAccountStatus.INACTIVE ? new Date() : null,
      whoCreated: String(userId),
    },
  });
}

export async function createGeneratedAccounts({
  companyId,
  description,
  type,
  status,
  tx,
  userId,
}: {
  companyId: number;
  description: string;
  type: DefaultAccountTemplateType;
  status: ChartAccountStatus;
  tx: Prisma.TransactionClient;
  userId: number;
}) {
  if (type !== DefaultAccountTemplateType.COLLECTION) {
    throw new BadRequestException('Collection type must be Collection.');
  }

  const chartAccount = await createGeneratedChartAccount({
    companyId,
    role: 'REVENUE_PARENT',
    resultKey: 'revenueCoaId',
    title: description,
    accountLevel: ChartAccountLevel.SPECIFIC,
    accountType: ChartAccountType.REVENUE,
    accountNature: AccountNature.CREDIT,
    accountGroup: [SystemAccountGroupTags.revenue, SystemAccountGroupTags.defaultAccountRevenueParent],
    isPostingAccount: true,
    status,
    tx,
    userId,
  });

  return {
    expenseCoaId: undefined,
    revenueCoaId: chartAccount.id,
  };
}

export async function updateChartAccountTitle(chartAccountId: bigint | null, accountTitle: string, tx: Prisma.TransactionClient, userId: number) {
  if (!chartAccountId) {
    return;
  }

  await tx.chartAccount.update({
    where: { id: chartAccountId },
    data: { accountTitle, whoModified: String(userId) },
  });
}

export async function updateLinkedChartAccountStatus(
  template: { companyId: number; expenseCoaId?: bigint | null; revenueCoaId: bigint | null },
  status: ChartAccountStatus,
  tx: Prisma.TransactionClient,
  userId: number,
) {
  const chartAccountIds = [template.expenseCoaId, template.revenueCoaId].filter((id): id is bigint => Boolean(id));

  if (chartAccountIds.length === 0) {
    return;
  }

  await tx.chartAccount.updateMany({
    where: { id: { in: chartAccountIds }, companyId: template.companyId },
    data: {
      status,
      deletedAt: status === ChartAccountStatus.INACTIVE ? new Date() : null,
      whoModified: String(userId),
    },
  });
}
