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
