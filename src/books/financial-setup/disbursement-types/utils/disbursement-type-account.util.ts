import { BadRequestException } from '@nestjs/common';
import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType, DefaultAccountTemplateType, Prisma } from '#gr8neo/prisma/books';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { generateNextAccountCodeFromSiblings } from '../../chart-of-accounts/utils/chart-account-code.util';
import {
  findSystemAccountGroupOrThrow,
  mergeAccountGroupTags,
  SystemAccountGroups,
  SystemAccountGroupTags,
} from '../../chart-of-accounts/utils/system-account-groups.util';
import type {
  DisbursementTypeParentRole,
  DisbursementTypePayload,
  DisbursementTypePrismaClient,
  GeneratedAccountRequest,
  ParentChartAccountReference,
} from '../types/disbursement-type.type';

export function getDefaultAccountParentDefinition(role: DisbursementTypeParentRole) {
  if (role === 'EXPENSE_PARENT') {
    return SystemAccountGroups.defaultAccount.expenseParent;
  }

  if (role === 'REVENUE_PARENT') {
    return SystemAccountGroups.defaultAccount.revenueParent;
  }

  return SystemAccountGroups.defaultAccount.revenueParent;
}

export function isDescendantOrSelf(
  accountId: bigint,
  rootAccountId: bigint,
  accountById: Map<
    bigint,
    {
      id: bigint;
      parentAccountId: bigint | null;
    }
  >,
) {
  let currentId: bigint | null = accountId;

  while (currentId) {
    if (currentId === rootAccountId) {
      return true;
    }

    currentId = accountById.get(currentId)?.parentAccountId ?? null;
  }

  return false;
}

export async function getExpenseParentOptions(companyId: number, tx: DisbursementTypePrismaClient) {
  const root = await findSystemAccountGroupOrThrow(tx, companyId, SystemAccountGroups.defaultAccount.expenseParent);
  const accounts = await tx.chartAccount.findMany({
    where: {
      companyId,
      accountType: ChartAccountType.EXPENSE,
      accountNature: AccountNature.DEBIT,
      status: ChartAccountStatus.ACTIVE,
      deletedAt: null,
      isPostingAccount: false,
    },
    select: {
      id: true,
      accountCode: true,
      accountTitle: true,
      accountLevel: true,
      parentAccountId: true,
    },
    orderBy: [{ accountCode: 'asc' }],
  });
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  return accounts.filter((account) => isDescendantOrSelf(account.id, root.id, accountById));
}

export async function findExpenseParentOptionOrThrow(
  companyId: number,
  accountId: bigint,
  tx: DisbursementTypePrismaClient,
): Promise<ParentChartAccountReference> {
  const options = await getExpenseParentOptions(companyId, tx);
  const account = options.find((option) => option.id === accountId);

  if (!account) {
    throw new BadRequestException('Expense parent account must be an active Expenses group account.');
  }

  return {
    id: account.id,
    accountCode: account.accountCode,
    accountLevel: account.accountLevel,
  };
}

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

export async function generateNextAccountCode(
  companyId: number,
  parentAccountId: bigint,
  parentAccountCode: string,
  accountLevel: ChartAccountLevel,
  tx: DisbursementTypePrismaClient,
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

export async function findMappedParentOrThrow(companyId: number, accountRole: DisbursementTypeParentRole, tx: DisbursementTypePrismaClient) {
  const definition = getDefaultAccountParentDefinition(accountRole);

  return findSystemAccountGroupOrThrow(tx, companyId, definition);
}

export function getGeneratedAccountRequests(
  type: DefaultAccountTemplateType,
  description: string,
  selectedExpenseParent?: ParentChartAccountReference,
): GeneratedAccountRequest[] {
  if (type === DefaultAccountTemplateType.EXPENSE) {
    return [
      {
        role: 'EXPENSE_PARENT',
        selectedParentAccount: selectedExpenseParent,
        resultKey: 'expenseCoaId',
        title: description,
        accountLevel: ChartAccountLevel.SPECIFIC,
        accountType: ChartAccountType.EXPENSE,
        accountNature: AccountNature.DEBIT,
        accountGroup: 'Expenses',
        isPostingAccount: true,
      },
    ];
  }

  if (type === DefaultAccountTemplateType.COLLECTION) {
    return [
      {
        role: 'REVENUE_PARENT',
        resultKey: 'revenueCoaId',
        title: description,
        accountLevel: ChartAccountLevel.SPECIFIC,
        accountType: ChartAccountType.REVENUE,
        accountNature: AccountNature.CREDIT,
        accountGroup: [SystemAccountGroupTags.revenue, SystemAccountGroupTags.defaultAccountRevenueParent],
        isPostingAccount: true,
      },
    ];
  }

  throw new BadRequestException('Disbursement type must be Expense.');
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
  expenseCoaId,
  expenseParentCoaId,
  type,
  status,
  tx,
  userId,
}: {
  companyId: number;
  description: string;
  expenseCoaId?: string;
  expenseParentCoaId?: string;
  type: DefaultAccountTemplateType;
  status: ChartAccountStatus;
  tx: Prisma.TransactionClient;
  userId: number;
}) {
  const result: {
    expenseCoaId?: bigint;
    revenueCoaId?: bigint;
  } = {};

  if (type === DefaultAccountTemplateType.EXPENSE && expenseCoaId) {
    const selectedAccount = await findSelectableExpenseAccountOrThrow(companyId, parsePositiveBigIntId(expenseCoaId, 'expenseCoaId'), tx);

    return {
      expenseCoaId: selectedAccount.id,
    };
  }

  const selectedExpenseParent =
    type === DefaultAccountTemplateType.EXPENSE && expenseParentCoaId
      ? await findExpenseParentOptionOrThrow(companyId, parsePositiveBigIntId(expenseParentCoaId, 'expenseParentCoaId'), tx)
      : undefined;

  for (const account of getGeneratedAccountRequests(type, description, selectedExpenseParent)) {
    const chartAccount = await createGeneratedChartAccount({
      companyId,
      status,
      tx,
      userId,
      parentAccount: account.selectedParentAccount,
      ...account,
    });

    if (account.resultKey) {
      result[account.resultKey] = chartAccount.id;
    }
  }

  return result;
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

export async function updateGeneratedAccountTitles({
  description,
  template,
  tx,
  userId,
}: {
  description: string;
  template: DisbursementTypePayload;
  tx: Prisma.TransactionClient;
  userId: number;
}) {
  if (template.type === DefaultAccountTemplateType.EXPENSE) {
    await updateChartAccountTitle(template.expenseCoaId, description, tx, userId);
    return;
  }

  if (template.type === DefaultAccountTemplateType.COLLECTION) {
    await updateChartAccountTitle(template.revenueCoaId, description, tx, userId);
    return;
  }

  throw new BadRequestException('Disbursement type must be Expense.');
}

export async function updateExpenseGeneratedAccountParent({
  companyId,
  expenseParentCoaId,
  template,
  tx,
  userId,
}: {
  companyId: number;
  expenseParentCoaId: string;
  template: DisbursementTypePayload;
  tx: Prisma.TransactionClient;
  userId: number;
}) {
  if (!template.expenseCoaId) {
    return;
  }

  const parentAccount = await findExpenseParentOptionOrThrow(companyId, parsePositiveBigIntId(expenseParentCoaId, 'expenseParentCoaId'), tx);

  if (template.expenseCoa?.parentAccountId === parentAccount.id) {
    return;
  }

  const accountCode = await generateNextAccountCode(companyId, parentAccount.id, parentAccount.accountCode, ChartAccountLevel.SPECIFIC, tx);

  await tx.chartAccount.update({
    where: { id: template.expenseCoaId },
    data: {
      accountCode,
      parentAccountId: parentAccount.id,
      whoModified: String(userId),
    },
  });
}

export async function updateLinkedChartAccountStatus(
  template: { companyId: number; expenseCoaId: bigint | null; revenueCoaId: bigint | null },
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
