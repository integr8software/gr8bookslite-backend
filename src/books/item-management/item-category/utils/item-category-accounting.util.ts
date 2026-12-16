import { BadRequestException } from '@nestjs/common';
import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { ChartAccount, ChartAccountLevel, ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';
import { readChartCodeSettings } from '../../../financial-setup/chart-of-accounts/settings/chart-code-settings';
import { generateNextAccountCodeFromSiblings } from '../../../financial-setup/chart-of-accounts/utils/chart-account-code.util';
import { findSystemAccountGroupOrThrow, SystemAccountGroups } from '../../../financial-setup/chart-of-accounts/utils/system-account-groups.util';

type PrismaClientLike = BooksSeedTransaction;

type ItemCategoryAccountRole = 'inventory' | 'sales' | 'costOfSales' | 'expense';

export type ItemCategoryAccountingRequirements = {
  requiresInventoryAccount: boolean;
  requiresSalesAccount: boolean;
  requiresCostOfSalesAccount: boolean;
  requiresExpenseAccount: boolean;
};

export type ItemCategoryAccountingAccountIds = {
  inventoryAccountId?: bigint;
  salesAccountId?: bigint;
  costOfSalesAccountId?: bigint;
  expenseAccountId?: bigint;
};

const DefaultItemCategoryAccountingRequirements: ItemCategoryAccountingRequirements = {
  requiresInventoryAccount: true,
  requiresSalesAccount: true,
  requiresCostOfSalesAccount: true,
  requiresExpenseAccount: true,
};

const ItemCategoryAccountDefinitions: Record<
  ItemCategoryAccountRole,
  {
    parent: (typeof SystemAccountGroups.itemCategory)[keyof typeof SystemAccountGroups.itemCategory];
    titlePrefix: string;
  }
> = {
  inventory: {
    parent: SystemAccountGroups.itemCategory.inventoryParent,
    titlePrefix: 'Inventory',
  },
  sales: {
    parent: SystemAccountGroups.itemCategory.salesParent,
    titlePrefix: 'Sales',
  },
  costOfSales: {
    parent: SystemAccountGroups.itemCategory.costOfSalesParent,
    titlePrefix: 'Cost of Sales',
  },
  expense: {
    parent: SystemAccountGroups.itemCategory.expenseParent,
    titlePrefix: 'Expense',
  },
};

export async function resolveItemCategoryAccountingAccounts(
  tx: PrismaClientLike,
  companyId: number,
  categoryName: string,
  requirements: ItemCategoryAccountingRequirements = DefaultItemCategoryAccountingRequirements,
  preservedAccountIds: ItemCategoryAccountingAccountIds = {},
): Promise<ItemCategoryAccountingAccountIds> {
  const inventoryAccountId = await resolveAccountForRequirement(requirements.requiresInventoryAccount, preservedAccountIds.inventoryAccountId, () =>
    resolvePostingAccount(tx, companyId, categoryName, ItemCategoryAccountDefinitions.inventory),
  );
  const salesAccountId = await resolveAccountForRequirement(requirements.requiresSalesAccount, preservedAccountIds.salesAccountId, () =>
    resolvePostingAccount(tx, companyId, categoryName, ItemCategoryAccountDefinitions.sales),
  );
  const costOfSalesAccountId = await resolveAccountForRequirement(requirements.requiresCostOfSalesAccount, preservedAccountIds.costOfSalesAccountId, () =>
    resolvePostingAccount(tx, companyId, categoryName, ItemCategoryAccountDefinitions.costOfSales),
  );
  const expenseAccountId = await resolveAccountForRequirement(requirements.requiresExpenseAccount, preservedAccountIds.expenseAccountId, () =>
    resolvePostingAccount(tx, companyId, categoryName, ItemCategoryAccountDefinitions.expense),
  );

  return {
    inventoryAccountId,
    salesAccountId,
    costOfSalesAccountId,
    expenseAccountId,
  };
}

/** One account a top-level category posts to: the existing account it reuses (with its group), or the title it would create (accountId null). */
export type ItemCategoryAccountPreview = { label: string; accountTitle: string; accountId: string | null; groupTitle?: string };

type FoundCategoryAccount = { id: bigint; accountTitle: string; groupTitle?: string };

/**
 * Accounting Setup only (decision 2026-12-15): per role, the one active posting account titled "<Prefix> - <name>" of the role's
 * account type anywhere in the chart, so an own chart's existing account is reused instead of a second one under the mapped group.
 */
export async function findItemCategoryAccountsByTitle(tx: PrismaClientLike, companyId: number, categoryName: string) {
  const found: Partial<Record<ItemCategoryAccountRole, FoundCategoryAccount>> = {};
  for (const [role, definition] of Object.entries(ItemCategoryAccountDefinitions) as Array<
    [ItemCategoryAccountRole, (typeof ItemCategoryAccountDefinitions)[ItemCategoryAccountRole]]
  >) {
    const accounts = await tx.chartAccount.findMany({
      where: {
        companyId,
        accountTitle: { equals: getItemCategoryAccountTitle(definition.titlePrefix, categoryName), mode: 'insensitive' },
        accountType: definition.parent.accountType,
        isPostingAccount: true,
        status: ChartAccountStatus.ACTIVE,
        deletedAt: null,
      },
      select: { id: true, accountTitle: true, parentAccount: { select: { accountTitle: true } } },
      take: 2,
    });
    // Only an unambiguous match is reused; two accounts with the same title are left to the user.
    if (accounts.length === 1)
      found[role] = { id: accounts[0].id, accountTitle: accounts[0].accountTitle, groupTitle: accounts[0].parentAccount?.accountTitle };
  }
  return found;
}

/** The found accounts as the ids resolveItemCategoryAccountingAccounts keeps instead of creating new ones. */
export function toPreservedAccountIds(found: Partial<Record<ItemCategoryAccountRole, FoundCategoryAccount>>): ItemCategoryAccountingAccountIds {
  return {
    inventoryAccountId: found.inventory?.id,
    salesAccountId: found.sales?.id,
    costOfSalesAccountId: found.costOfSales?.id,
    expenseAccountId: found.expense?.id,
  };
}

/**
 * Read-only: the accounts a top-level category would reuse or create, so Accounting Setup can show them and ask before creating new
 * ones. An account under the mapped group comes first, then an exact-title account anywhere (findItemCategoryAccountsByTitle).
 * Throws like resolveItemCategoryAccountingAccounts when an Item Categories group is not set in Default Accounts.
 */
export async function previewItemCategoryAccountingAccounts(
  tx: PrismaClientLike,
  companyId: number,
  categoryName: string,
): Promise<ItemCategoryAccountPreview[]> {
  const elsewhere = await findItemCategoryAccountsByTitle(tx, companyId, categoryName);
  const previews: ItemCategoryAccountPreview[] = [];
  for (const [role, definition] of Object.entries(ItemCategoryAccountDefinitions) as Array<
    [ItemCategoryAccountRole, (typeof ItemCategoryAccountDefinitions)[ItemCategoryAccountRole]]
  >) {
    const parentAccount = await findSystemAccountGroupOrThrow(tx, companyId, definition.parent);
    const accountTitle = getItemCategoryAccountTitle(definition.titlePrefix, categoryName);
    const underGroup = await tx.chartAccount.findFirst({
      where: { companyId, parentAccountId: parentAccount.id, accountTitle: { equals: accountTitle, mode: 'insensitive' }, deletedAt: null },
      select: { id: true, accountTitle: true },
    });
    const existing = underGroup ? { id: underGroup.id, accountTitle: underGroup.accountTitle, groupTitle: parentAccount.accountTitle } : elsewhere[role];
    previews.push({
      label: definition.titlePrefix,
      accountTitle: existing?.accountTitle ?? accountTitle,
      accountId: existing?.id.toString() ?? null,
      groupTitle: existing?.groupTitle ?? parentAccount.accountTitle,
    });
  }
  return previews;
}

const ItemCategoryAccountIdFields: Record<ItemCategoryAccountRole, keyof ItemCategoryAccountingAccountIds> = {
  inventory: 'inventoryAccountId',
  sales: 'salesAccountId',
  costOfSales: 'costOfSalesAccountId',
  expense: 'expenseAccountId',
};

/**
 * Accounting Setup only (decision 2026-12-16): the accounts the user picked for a top-level category. Each must be an active posting
 * account of the company with the role's account type (the type of the role's Item Categories group). Returns the ids to keep and
 * the preview labels (title prefixes) they cover, so no new account is asked for those roles.
 */
export async function findPickedItemCategoryAccounts(
  tx: PrismaClientLike,
  companyId: number,
  picks: Partial<Record<keyof ItemCategoryAccountingAccountIds, string>>,
): Promise<{ accountIds: ItemCategoryAccountingAccountIds; labels: Set<string> }> {
  const accountIds: ItemCategoryAccountingAccountIds = {};
  const labels = new Set<string>();
  for (const [role, definition] of Object.entries(ItemCategoryAccountDefinitions) as Array<
    [ItemCategoryAccountRole, (typeof ItemCategoryAccountDefinitions)[ItemCategoryAccountRole]]
  >) {
    const field = ItemCategoryAccountIdFields[role];
    const picked = picks[field];
    if (!picked) continue;
    const account = await tx.chartAccount.findFirst({
      where: {
        id: BigInt(picked),
        companyId,
        accountType: definition.parent.accountType ?? undefined,
        isPostingAccount: true,
        status: ChartAccountStatus.ACTIVE,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!account) {
      throw new BadRequestException(
        `Choose an active ${(definition.parent.accountType ?? 'matching').toLowerCase()} posting account for ${definition.titlePrefix}.`,
      );
    }
    accountIds[field] = account.id;
    labels.add(definition.titlePrefix);
  }
  return { accountIds, labels };
}

/** Title prefixes of the accounts a top-level category posts to (Inventory, Sales, Cost of Sales, Expense). */
export const ItemCategoryAccountTitlePrefixes = Object.values(ItemCategoryAccountDefinitions).map((definition) => definition.titlePrefix);

async function resolveAccountForRequirement(required: boolean, preservedAccountId: bigint | undefined, resolve: () => Promise<bigint>) {
  if (!required || preservedAccountId !== undefined) {
    return preservedAccountId;
  }

  return resolve();
}

function getItemCategoryAccountTitle(prefix: string, categoryName: string) {
  return `${prefix} - ${categoryName.trim()}`;
}

async function resolvePostingAccount(
  tx: PrismaClientLike,
  companyId: number,
  categoryName: string,
  definition: {
    parent: (typeof SystemAccountGroups.itemCategory)[keyof typeof SystemAccountGroups.itemCategory];
    titlePrefix: string;
  },
) {
  const parentAccount = await findSystemAccountGroupOrThrow(tx, companyId, definition.parent);
  const accountTitle = getItemCategoryAccountTitle(definition.titlePrefix, categoryName);
  const generatedDescription = getItemCategoryAccountDescription(categoryName);
  const chartAccountFindFirstArgs1 = {
    where: {
      companyId,
      parentAccountId: parentAccount.id,
      accountTitle: {
        equals: accountTitle,
        mode: 'insensitive',
      },
      deletedAt: null,
    },
    select: {
      id: true,
      description: true,
    },
  } satisfies Prisma.ChartAccountFindFirstArgs;
  const findFirstChartAccount1 = tx.chartAccount.findFirst<typeof chartAccountFindFirstArgs1>;
  const existingAccount = await findFirstChartAccount1(chartAccountFindFirstArgs1);

  if (existingAccount) {
    if (existingAccount.description === generatedDescription) {
      const chartAccountUpdateArgs2 = {
        where: {
          id: existingAccount.id,
        },
        data: {
          description: null,
        },
      } satisfies Prisma.ChartAccountUpdateArgs;
      const updateChartAccount2 = tx.chartAccount.update<typeof chartAccountUpdateArgs2>;
      await updateChartAccount2(chartAccountUpdateArgs2);
    }

    return existingAccount.id;
  }

  const accountCode = await generateNextPostingAccountCode(tx, companyId, parentAccount);
  const chartAccountCreateArgs3 = {
    data: {
      companyId,
      parentAccountId: parentAccount.id,
      accountCode,
      accountTitle,
      accountLevel: ChartAccountLevel.SPECIFIC,
      accountType: parentAccount.accountType,
      accountNature: parentAccount.accountNature,
      accountGroup: parentAccount.accountGroup ?? undefined,
      statementSection: parentAccount.statementSection,
      reportAlias: parentAccount.reportAlias,
      description: null,
      isPostingAccount: true,
      withSubsidiary: false,
      contraAccount: false,
      showTotal: false,
      orderNo: parentAccount.orderNo,
      status: ChartAccountStatus.ACTIVE,
    },
    select: {
      id: true,
    },
  } satisfies Prisma.ChartAccountCreateArgs;
  const createChartAccount3 = tx.chartAccount.create<typeof chartAccountCreateArgs3>;
  const account = await createChartAccount3(chartAccountCreateArgs3);

  return account.id;
}

function getItemCategoryAccountDescription(categoryName: string) {
  return `Auto-created item category account for ${categoryName.trim()}.`;
}

async function generateNextPostingAccountCode(tx: PrismaClientLike, companyId: number, parentAccount: Pick<ChartAccount, 'id' | 'accountCode'>) {
  const chartAccountFindManyArgs4 = {
    where: {
      companyId,
      parentAccountId: parentAccount.id,
    },
    select: {
      accountCode: true,
    },
  } satisfies Prisma.ChartAccountFindManyArgs;
  const findManyChartAccount4 = tx.chartAccount.findMany<typeof chartAccountFindManyArgs4>;
  const siblings = await findManyChartAccount4(chartAccountFindManyArgs4);

  return generateNextAccountCodeFromSiblings({
    parentCode: parentAccount.accountCode,
    accountLevel: ChartAccountLevel.SPECIFIC,
    siblingCodes: siblings.map((sibling) => sibling.accountCode),
    settings: await readChartCodeSettings(tx, companyId),
  });
}
