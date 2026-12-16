import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType, DiscountType } from '#gr8neo/prisma/books';
import { BadRequestException } from '@nestjs/common';
import { findPickedDiscountChartAccount, getGeneratedDiscountAccountTitle, resolveDiscountChartAccount } from './discount-chart-account.util';

describe('discount-chart-account.util', () => {
  function createWriteClient() {
    const chartAccount = {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
    };

    const companyAccountMapping = { findUnique: jest.fn() };
    // No stored Chart of Accounts settings: the default 10-digit format applies.
    const moduleSetting = { findFirst: jest.fn().mockResolvedValue(null) };

    return { chartAccount, companyAccountMapping, moduleSetting };
  }

  it('reuses an existing active account with the same title under the discount parent', async () => {
    const tx = createWriteClient();
    const parent = createParentAccount();
    const existing = { id: 91n, accountTitle: 'Purchase Discount - Loyalty' };
    tx.companyAccountMapping.findUnique.mockResolvedValueOnce({ chartAccount: parent });
    tx.chartAccount.findFirst.mockResolvedValue(existing);

    const result = await resolveDiscountChartAccount(tx as never, {
      companyId: 12,
      type: DiscountType.PURCHASES,
      accountTitle: 'Purchase Discount - Loyalty',
      createdByUserId: 7,
    });

    expect(result).toBe(existing);
    expect(tx.chartAccount.findFirst).toHaveBeenCalledWith({
      where: {
        companyId: 12,
        parentAccountId: parent.id,
        accountTitle: {
          equals: 'Purchase Discount - Loyalty',
          mode: 'insensitive',
        },
        deletedAt: null,
        status: ChartAccountStatus.ACTIVE,
      },
    });
    expect(tx.chartAccount.create).not.toHaveBeenCalled();
  });

  it('creates a purchase discount contra-expense account with the next available code', async () => {
    const tx = createWriteClient();
    const parent = createParentAccount();
    const created = { id: 92n, accountCode: '5010203002' };
    tx.companyAccountMapping.findUnique.mockResolvedValueOnce({ chartAccount: parent });
    tx.chartAccount.findMany.mockResolvedValueOnce([{ accountCode: '5010203001' }, { accountCode: '5010203003' }]);
    tx.chartAccount.findFirst.mockResolvedValue(null);
    tx.chartAccount.create.mockResolvedValue(created);

    const result = await resolveDiscountChartAccount(tx as never, {
      companyId: 12,
      type: DiscountType.PURCHASES,
      accountTitle: 'Purchase Discount - Loyalty',
      createdByUserId: 7,
    });

    expect(result).toBe(created);
    expect(tx.chartAccount.create).toHaveBeenCalledWith({
      data: {
        companyId: 12,
        parentAccountId: parent.id,
        accountCode: '5010203002',
        accountTitle: 'Purchase Discount - Loyalty',
        accountLevel: ChartAccountLevel.SPECIFIC,
        accountType: ChartAccountType.EXPENSE,
        accountNature: AccountNature.CREDIT,
        accountGroup: ['Discounts Purchase Parent', 'Purchasing'],
        statementSection: parent.statementSection,
        reportAlias: 'Purchase Discount - Loyalty',
        description: 'Generated from Discounts for Purchase Discount - Loyalty.',
        isPostingAccount: true,
        withSubsidiary: false,
        contraAccount: true,
        showTotal: false,
        status: ChartAccountStatus.ACTIVE,
        currencyCode: parent.currencyCode,
        whoCreated: '7',
      },
    });
  });

  it('creates a sales discount as a contra-revenue account and preserves a system-created audit value', async () => {
    const tx = createWriteClient();
    const parent = createParentAccount({
      accountCode: '4010203000',
      accountType: ChartAccountType.REVENUE,
      accountNature: AccountNature.DEBIT,
      accountGroup: ['Discounts Sales Parent'],
    });
    tx.companyAccountMapping.findUnique.mockResolvedValueOnce({ chartAccount: parent });
    tx.chartAccount.findMany.mockResolvedValueOnce([]);
    tx.chartAccount.findFirst.mockResolvedValue(null);
    tx.chartAccount.create.mockResolvedValue({
      accountCode: '4010203001',
      accountType: ChartAccountType.REVENUE,
      accountNature: AccountNature.DEBIT,
      whoCreated: null,
    });

    const result = await resolveDiscountChartAccount(tx as never, {
      companyId: 12,
      type: DiscountType.SALES,
      accountTitle: 'Sales Discount - Seasonal',
      createdByUserId: null,
    });

    expect(result).toEqual(
      expect.objectContaining({
        accountCode: '4010203001',
        accountType: ChartAccountType.REVENUE,
        accountNature: AccountNature.DEBIT,
        whoCreated: null,
      }),
    );
  });

  it.each([
    [DiscountType.PURCHASES, '  Loyalty  ', 'Purchase Discount - Loyalty'],
    [DiscountType.SALES, '  Seasonal  ', 'Sales Discount - Seasonal'],
  ])('generates the account title for %s discounts', (type, name, expected) => {
    expect(getGeneratedDiscountAccountTitle(type, name)).toBe(expected);
  });
});

function createParentAccount(overrides: Record<string, unknown> = {}) {
  return {
    id: 40n,
    accountCode: '5010203000',
    accountLevel: ChartAccountLevel.SUB3,
    accountType: ChartAccountType.EXPENSE,
    accountNature: AccountNature.CREDIT,
    accountGroup: ['Discounts Purchase Parent', 'Purchasing'],
    statementSection: 'PROFIT_OR_LOSS',
    currencyCode: 'PHP',
    status: ChartAccountStatus.ACTIVE,
    deletedAt: null,
    isPostingAccount: false,
    ...overrides,
  };
}

describe('findPickedDiscountChartAccount', () => {
  it('uses an active revenue posting account of the company for a sales discount', async () => {
    const account = { id: 55n, accountTitle: 'Sales Returns and Discounts' };
    const tx = { chartAccount: { findFirst: jest.fn().mockResolvedValue(account) } };

    await expect(findPickedDiscountChartAccount(tx as never, { companyId: 12, type: DiscountType.SALES, chartAccountId: 55n })).resolves.toBe(account);
    expect(tx.chartAccount.findFirst).toHaveBeenCalledWith({
      where: { id: 55n, companyId: 12, accountType: ChartAccountType.REVENUE, isPostingAccount: true, status: ChartAccountStatus.ACTIVE, deletedAt: null },
    });
  });

  it('refuses an account of another company, another type or an inactive one', async () => {
    const tx = { chartAccount: { findFirst: jest.fn().mockResolvedValue(null) } };

    await expect(findPickedDiscountChartAccount(tx as never, { companyId: 12, type: DiscountType.PURCHASES, chartAccountId: 9n })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(tx.chartAccount.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: 12, accountType: ChartAccountType.EXPENSE }) }),
    );
  });
});
