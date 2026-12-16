import { ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { BadRequestException } from '@nestjs/common';
import {
  findItemCategoryAccountsByTitle,
  findPickedItemCategoryAccounts,
  previewItemCategoryAccountingAccounts,
  toPreservedAccountIds,
} from './item-category-accounting.util';

/** Item Categories groups mapped in Default Accounts, by role, with the account type each group has. */
const Groups: Record<string, { id: bigint; accountTitle: string; accountType: ChartAccountType }> = {
  INVENTORY_PARENT: { id: 10n, accountTitle: 'Inventories', accountType: ChartAccountType.ASSET },
  SALES_PARENT: { id: 20n, accountTitle: 'Sales', accountType: ChartAccountType.REVENUE },
  COST_OF_SALES_PARENT: { id: 30n, accountTitle: 'Cost of Sales', accountType: ChartAccountType.EXPENSE },
  EXPENSE_PARENT: { id: 40n, accountTitle: 'Item Expenses', accountType: ChartAccountType.EXPENSE },
};

/** A chart where "Inventory - Cameras" sits under "Item Inventories", not under the mapped Inventory Group. */
function createTx(elsewhere: Array<{ id: bigint; accountTitle: string; accountType: ChartAccountType; parent: string }>) {
  return {
    companyAccountMapping: {
      findUnique: jest.fn(async ({ where }: { where: { companyId_moduleCode_accountRole: { accountRole: string } } }) => {
        const group = Groups[where.companyId_moduleCode_accountRole.accountRole];
        return { chartAccount: { ...group, status: ChartAccountStatus.ACTIVE, deletedAt: null, isPostingAccount: false } };
      }),
    },
    chartAccount: {
      // Nothing under the mapped groups.
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn(async ({ where }: { where: { accountTitle: { equals: string }; accountType: ChartAccountType } }) =>
        elsewhere
          .filter((account) => account.accountTitle.toLowerCase() === where.accountTitle.equals.toLowerCase() && account.accountType === where.accountType)
          .map((account) => ({ id: account.id, accountTitle: account.accountTitle, parentAccount: { accountTitle: account.parent } })),
      ),
    },
  };
}

// Decision 2026-12-15: Accounting Setup reuses an exact-title account anywhere instead of creating a second one.
describe('item category accounts found by title', () => {
  it('previews an account under another group as used, with its group, and the others as created', async () => {
    const tx = createTx([{ id: 51n, accountTitle: 'Inventory - Cameras', accountType: ChartAccountType.ASSET, parent: 'Item Inventories' }]);

    const preview = await previewItemCategoryAccountingAccounts(tx as never, 11, 'Cameras');

    expect(preview[0]).toEqual({ label: 'Inventory', accountTitle: 'Inventory - Cameras', accountId: '51', groupTitle: 'Item Inventories' });
    expect(preview[1]).toMatchObject({ label: 'Sales', accountId: null, groupTitle: 'Sales' });
  });

  it('keeps only an unambiguous account of the role type', async () => {
    const tx = createTx([
      { id: 51n, accountTitle: 'Sales - Cameras', accountType: ChartAccountType.REVENUE, parent: 'Sales A' },
      { id: 52n, accountTitle: 'Sales - Cameras', accountType: ChartAccountType.REVENUE, parent: 'Sales B' },
      // An expense-typed "Inventory - Cameras" does not fit the Inventory role.
      { id: 53n, accountTitle: 'Inventory - Cameras', accountType: ChartAccountType.EXPENSE, parent: 'Other' },
    ]);

    const found = await findItemCategoryAccountsByTitle(tx as never, 11, 'Cameras');

    expect(toPreservedAccountIds(found)).toEqual({
      inventoryAccountId: undefined,
      salesAccountId: undefined,
      costOfSalesAccountId: undefined,
      expenseAccountId: undefined,
    });
  });
});

// Decision 2026-12-16: accounts picked in Accounting Setup are used for their roles, so no new account is asked for them.
describe('item category accounts picked in Accounting Setup', () => {
  it('keeps each picked account of the role type and names the roles it covers', async () => {
    const tx = { chartAccount: { findFirst: jest.fn(async ({ where }: { where: { id: bigint } }) => ({ id: where.id })) } };

    const picked = await findPickedItemCategoryAccounts(tx as never, 11, { inventoryAccountId: '51', expenseAccountId: '77' });

    expect(picked.accountIds).toEqual({ inventoryAccountId: 51n, expenseAccountId: 77n });
    expect([...picked.labels]).toEqual(['Inventory', 'Expense']);
    expect(tx.chartAccount.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 51n,
          companyId: 11,
          accountType: ChartAccountType.ASSET,
          isPostingAccount: true,
          status: ChartAccountStatus.ACTIVE,
        }),
      }),
    );
  });

  it('refuses a picked account that is not an active posting account of the role type', async () => {
    const tx = { chartAccount: { findFirst: jest.fn().mockResolvedValue(null) } };

    await expect(findPickedItemCategoryAccounts(tx as never, 11, { salesAccountId: '9' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('checks nothing when no account is picked', async () => {
    const tx = { chartAccount: { findFirst: jest.fn() } };

    await expect(findPickedItemCategoryAccounts(tx as never, 11, {})).resolves.toEqual({ accountIds: {}, labels: new Set() });
    expect(tx.chartAccount.findFirst).not.toHaveBeenCalled();
  });
});
