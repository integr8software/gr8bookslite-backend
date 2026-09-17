/* eslint-disable @typescript-eslint/no-unsafe-assignment -- Jest asymmetric matchers are typed as any. */
import { BadRequestException } from '@nestjs/common';
import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType, DefaultAccountTemplateType } from '@prisma/client';
import {
  createGeneratedAccounts,
  findExpenseParentOptionOrThrow,
  findSelectableExpenseAccountOrThrow,
  getDefaultAccountParentDefinition,
  getGeneratedAccountRequests,
  isDescendantOrSelf,
  updateExpenseGeneratedAccountParent,
  updateGeneratedAccountTitles,
  updateLinkedChartAccountStatus,
} from './disbursement-type-account.util';
import { SystemAccountGroups, SystemAccountGroupTags } from '../../chart-of-accounts/utils/system-account-groups.util';

describe('disbursement-type-account.util', () => {
  function createTx() {
    return {
      chartAccount: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };
  }

  it('resolves parent definitions and descendant relationships', () => {
    expect(getDefaultAccountParentDefinition('EXPENSE_PARENT')).toBe(SystemAccountGroups.defaultAccount.expenseParent);
    expect(getDefaultAccountParentDefinition('REVENUE_PARENT')).toBe(SystemAccountGroups.defaultAccount.revenueParent);
    expect(
      isDescendantOrSelf(
        3n,
        1n,
        new Map([
          [3n, { id: 3n, parentAccountId: 2n }],
          [2n, { id: 2n, parentAccountId: 1n }],
        ]),
      ),
    ).toBe(true);
    expect(
      isDescendantOrSelf(
        3n,
        4n,
        new Map([
          [3n, { id: 3n, parentAccountId: 2n }],
          [2n, { id: 2n, parentAccountId: 1n }],
        ]),
      ),
    ).toBe(false);
  });

  it('builds generated account requests for expense type and rejects unsupported types', () => {
    const requests = getGeneratedAccountRequests(DefaultAccountTemplateType.EXPENSE, 'Office Supplies', {
      id: 55n,
      accountCode: '5100000000',
      accountLevel: ChartAccountLevel.SUB1,
    });

    expect(requests[0]).toEqual(expect.objectContaining({ role: 'EXPENSE_PARENT', resultKey: 'expenseCoaId', accountType: ChartAccountType.EXPENSE }));
    expect(getGeneratedAccountRequests(DefaultAccountTemplateType.COLLECTION, 'Tuition')[0]).toEqual(
      expect.objectContaining({ role: 'REVENUE_PARENT', resultKey: 'revenueCoaId', accountType: ChartAccountType.REVENUE }),
    );
  });

  it('throws when selected expense account or parent is invalid', async () => {
    const tx = createTx();
    tx.chartAccount.findFirst.mockResolvedValue(null);
    tx.chartAccount.findMany.mockResolvedValueOnce([{ id: 50n, accountGroup: [SystemAccountGroupTags.defaultAccountExpenseParent] }]).mockResolvedValueOnce([]);

    await expect(findSelectableExpenseAccountOrThrow(11, 101n, tx as never)).rejects.toThrow(new BadRequestException('Select an active posting account.'));
    await expect(findExpenseParentOptionOrThrow(11, 88n, tx as never)).rejects.toThrow(
      new BadRequestException('Expense parent account must be an active Expenses group account.'),
    );
  });

  it('uses selected existing expense account when provided', async () => {
    const tx = createTx();
    tx.chartAccount.findFirst.mockResolvedValue({ id: 101n });

    await expect(
      createGeneratedAccounts({
        companyId: 11,
        description: 'Office Supplies',
        expenseCoaId: '101',
        type: DefaultAccountTemplateType.EXPENSE,
        status: ChartAccountStatus.ACTIVE,
        tx: tx as never,
        userId: 7,
      }),
    ).resolves.toEqual({ expenseCoaId: 101n });
    expect(tx.chartAccount.create).not.toHaveBeenCalled();
  });

  it('creates generated expense account under selected parent', async () => {
    const tx = createTx();
    const root = {
      id: 50n,
      accountCode: '5100000000',
      accountTitle: 'Expenses',
      accountLevel: ChartAccountLevel.SUB1,
      parentAccountId: null,
      accountGroup: [SystemAccountGroupTags.defaultAccountExpenseParent],
    };
    const parent = { id: 88n, accountCode: '5110000000', accountTitle: 'Office', accountLevel: ChartAccountLevel.SUB1, parentAccountId: 50n };
    tx.chartAccount.findMany.mockResolvedValueOnce([root]).mockResolvedValueOnce([root, parent]).mockResolvedValueOnce([]);
    tx.chartAccount.create.mockResolvedValue({ id: 101n });

    await expect(
      createGeneratedAccounts({
        companyId: 11,
        description: 'Office Supplies',
        expenseParentCoaId: '88',
        type: DefaultAccountTemplateType.EXPENSE,
        status: ChartAccountStatus.ACTIVE,
        tx: tx as never,
        userId: 7,
      }),
    ).resolves.toEqual({ expenseCoaId: 101n });
    expect(tx.chartAccount.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          accountTitle: 'Office Supplies',
          accountType: ChartAccountType.EXPENSE,
          accountNature: AccountNature.DEBIT,
          parentAccountId: 88n,
        }),
      }),
    );
  });

  it('updates generated titles, parent, and linked statuses only when needed', async () => {
    const tx = createTx();
    const template = {
      companyId: 11,
      type: DefaultAccountTemplateType.EXPENSE,
      expenseCoaId: 101n,
      revenueCoaId: null,
      expenseCoa: { parentAccountId: 88n },
    };

    await updateGeneratedAccountTitles({ description: 'Office Supplies', template: template as never, tx: tx as never, userId: 7 });
    expect(tx.chartAccount.update).toHaveBeenCalledWith({
      where: { id: 101n },
      data: { accountTitle: 'Office Supplies', whoModified: '7' },
    });

    tx.chartAccount.findMany
      .mockResolvedValueOnce([{ id: 50n, accountCode: '5100000000', accountGroup: [SystemAccountGroupTags.defaultAccountExpenseParent] }])
      .mockResolvedValueOnce([{ id: 88n, accountCode: '5110000000', accountLevel: ChartAccountLevel.SUB1, parentAccountId: 50n }]);
    await updateExpenseGeneratedAccountParent({ companyId: 11, expenseParentCoaId: '88', template: template as never, tx: tx as never, userId: 7 });
    expect(tx.chartAccount.update).toHaveBeenCalledTimes(1);

    await updateLinkedChartAccountStatus(template, ChartAccountStatus.INACTIVE, tx as never, 7);
    expect(tx.chartAccount.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [101n] }, companyId: 11 },
      data: {
        status: ChartAccountStatus.INACTIVE,
        deletedAt: expect.any(Date),
        whoModified: '7',
      },
    });
  });
});
