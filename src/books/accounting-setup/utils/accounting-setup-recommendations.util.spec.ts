import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { SystemAccountGroupTags } from '../../financial-setup/chart-of-accounts/utils/system-account-groups.util';
import {
  recommendByGroupTags,
  recordNameFromTitle,
  recordsFromRows,
  sanitizeAiRecommendations,
  sanitizeAiRecords,
  sanitizeMemoAccounts,
  MemoTypePrompts,
  type SetupAccount,
} from './accounting-setup-recommendations.util';

const account = (
  id: number,
  accountTitle: string,
  accountType: ChartAccountType,
  isPostingAccount: boolean,
  accountGroup: string[] | null = null,
): SetupAccount => ({
  id: BigInt(id),
  parentAccountId: null,
  accountCode: `C${id}`,
  accountTitle,
  accountLevel: isPostingAccount ? ChartAccountLevel.SPECIFIC : ChartAccountLevel.SUB1,
  accountType,
  accountNature: AccountNature.DEBIT,
  accountGroup,
  isPostingAccount,
  status: ChartAccountStatus.ACTIVE,
  deletedAt: null,
});

const accounts = [
  account(1, 'VAT on purchases', ChartAccountType.ASSET, true, [SystemAccountGroupTags.taxMaintenanceInputTaxAccount]),
  account(2, 'Price reductions', ChartAccountType.REVENUE, false, [SystemAccountGroupTags.salesDiscount]),
  account(3, 'Consulting', ChartAccountType.REVENUE, true, [SystemAccountGroupTags.serviceRevenues]),
  account(5, 'Input VAT', ChartAccountType.ASSET, true),
  account(6, 'Consulting Services', ChartAccountType.REVENUE, true),
  account(4, 'Rent Expense', ChartAccountType.EXPENSE, true),
];

describe('accounting setup recommendations', () => {
  it('matches roles by account group tags, never by title, only when the account fits the role', () => {
    const result = recommendByGroupTags(accounts);

    expect(result.mappings).toEqual(
      expect.arrayContaining([
        { moduleCode: 'TXM', accountRole: 'INPUT_TAX_ACCOUNT', chartAccountId: '1' },
        { moduleCode: 'DSM', accountRole: 'SALES_DISCOUNT_PARENT', chartAccountId: '2' },
      ]),
    );
    expect(result.records.disbursementTypes).toEqual([{ name: 'Rent Expense', expenseCoaId: '4' }]);
    expect(result.mappings).not.toContainEqual(expect.objectContaining({ chartAccountId: '5' }));
    expect(result.records.services).toEqual([{ name: 'Consulting', revenueCoaId: '3' }]);
  });

  it('drops AI suggestions with unknown accounts or accounts that do not fit, and falls back to group tags', () => {
    const result = sanitizeAiRecommendations(
      {
        mappings: [
          { role: 'DSM:SALES_DISCOUNT_PARENT', accountId: '3' }, // posting account: invalid for a group role
          { role: 'NOPE:ROLE', accountId: '1' },
        ],
        disbursementTypes: [
          { name: 'Rent', accountId: '4' },
          { name: 'Invented', accountId: '999' },
          { name: 'Group account', accountId: '2' },
        ],
        services: [{ name: 'Expense service', accountId: '4' }],
      },
      accounts,
    );

    expect(result.mappings).toContainEqual({ moduleCode: 'DSM', accountRole: 'SALES_DISCOUNT_PARENT', chartAccountId: '2' });
    expect(result.records.disbursementTypes).toEqual([{ name: 'Rent', expenseCoaId: '4' }]);
    expect(result.records.services).toEqual([]);
    expect(result.records.collectionTypes).toEqual([]);
  });

  // Decision 2026-12-15: disbursement and collection types take any posting account, Accounts Payable and Receivable included.
  it('accepts Accounts Payable for disbursement types and Accounts Receivable for collection types', () => {
    const payable = account(7, 'Accounts Payable - Trade', ChartAccountType.LIABILITY, true);
    const receivable = account(8, 'Accounts Receivable - Trade', ChartAccountType.ASSET, true);
    const records = sanitizeAiRecords(
      { disbursementTypes: [{ name: 'Supplier Payment', accountId: '7' }], collectionTypes: [{ name: 'Customer Collection', accountId: '8' }] },
      [...accounts, payable, receivable],
    );

    expect(records.disbursementTypes).toEqual([{ name: 'Supplier Payment', expenseCoaId: '7' }]);
    expect(records.collectionTypes).toEqual([{ name: 'Customer Collection', revenueCoaId: '8' }]);
  });

  it('sorts an uploaded list without AI and keeps rows without a matching account for review', () => {
    const records = recordsFromRows([['Office rent', 'C4'], ['Consulting fee', 'consulting services'], ['VAT', 'C5'], []], accounts);

    expect(records).toEqual({
      disbursementTypes: [{ name: 'Office rent', expenseCoaId: '4' }],
      collectionTypes: [],
      services: [{ name: 'Consulting fee', revenueCoaId: '6' }],
    });
  });

  it('puts every row of a step upload in that kind, suggests an account from a name and keeps unmatched rows', () => {
    const records = recordsFromRows([['Rent'], ['C1'], ['Unknown', 'X9'], ['Input VAT']], accounts, 'disbursementTypes');

    expect(records.disbursementTypes).toEqual([
      // Name only: the one posting account whose title contains it.
      { name: 'Rent', expenseCoaId: '4' },
      // Account only: its title becomes the name.
      { name: 'VAT on purchases', expenseCoaId: '1' },
      { name: 'Unknown', expenseCoaId: '' },
      { name: 'Input VAT', expenseCoaId: '5' },
    ]);
  });

  // Decision 2026-12-15: collection types are suggested from configuration (mappings, tags), never from titles.
  it('suggests collection types from the mapped Default Receivable and non-sales revenue accounts', () => {
    const receivable = account(9, 'Trade Receivables', ChartAccountType.ASSET, true);
    const interest = account(10, 'Interest Income', ChartAccountType.REVENUE, true, [SystemAccountGroupTags.revenue]);
    const itemSales = account(11, 'Sales - Cameras', ChartAccountType.REVENUE, true, [
      SystemAccountGroupTags.revenue,
      SystemAccountGroupTags.itemCategorySalesParent,
    ]);
    const chart = [...accounts, receivable, interest, itemSales];

    const result = recommendByGroupTags(chart, [{ moduleCode: 'PM', accountRole: 'DEFAULT_RECEIVABLE_ACCOUNT', chartAccountId: 9n }]);

    expect(result.records.collectionTypes).toEqual([
      { name: 'Trade Receivables', revenueCoaId: '9' },
      { name: 'Interest Income', revenueCoaId: '10' },
    ]);
    // Service revenue (3) and item sales (11) are sales, not collection types.
    expect(recommendByGroupTags(accounts).records.collectionTypes).toEqual([]);
  });

  it('keeps a service row whose account is not Revenue, without the account', () => {
    expect(recordsFromRows([['Repairs', 'C4']], accounts, 'services').services).toEqual([{ name: 'Repairs', revenueCoaId: '' }]);
  });
});

describe('sanitizeMemoAccounts', () => {
  const memoChart: SetupAccount[] = [
    { ...account(10, 'Revenues', ChartAccountType.REVENUE, false), accountCode: '4000000', accountLevel: ChartAccountLevel.MAJOR },
    {
      ...account(11, 'Service Revenues - Subscription', ChartAccountType.REVENUE, true),
      accountCode: '4000001',
      parentAccountId: 10n,
      accountNature: AccountNature.CREDIT,
    },
    { ...account(12, 'Discounts Given', ChartAccountType.REVENUE, true), accountCode: '4000002', parentAccountId: 10n, accountNature: AccountNature.DEBIT },
    { ...account(13, 'Rent Expense', ChartAccountType.EXPENSE, true), accountCode: '6000001' },
  ];

  it('keeps known default memo names on accounts of the standard type and nature, once each', () => {
    expect(
      sanitizeMemoAccounts(
        {
          memoTypes: [
            { memoKind: 'CREDIT', name: 'Sales Discount', accountId: '12' },
            { memoKind: 'CREDIT', name: 'Sales Discount', accountId: '11' },
            { memoKind: 'CREDIT', name: 'Overbilling Adjustment', accountId: '11' },
            { memoKind: 'DEBIT', name: 'Invented', accountId: '11' },
            { memoKind: 'DEBIT', name: 'Bank Charge', accountId: '99' },
          ],
        },
        memoChart,
      ),
    ).toEqual([
      { memoKind: 'CREDIT', name: 'Sales Discount', accountId: '12' },
      { memoKind: 'CREDIT', name: 'Overbilling Adjustment', accountId: '11' },
    ]);
  });

  it('sends each memo type with its standard account; returns, discounts and allowances are contra revenue', () => {
    const standard = (name: string) => MemoTypePrompts.find((memo) => memo.memoKind === 'CREDIT' && memo.name === name)?.standardAccount;
    expect(standard('Sales Return')).toEqual({ title: 'Sales Returns', type: ChartAccountType.REVENUE, nature: AccountNature.DEBIT });
    expect(standard('Sales Discount')?.nature).toBe(AccountNature.DEBIT);
    expect(standard('Price Adjustment')?.nature).toBe(AccountNature.DEBIT);
  });

  it('rejects a normal revenue account for contra memo types and a wrong type for a charge', () => {
    expect(
      sanitizeMemoAccounts(
        {
          memoTypes: [
            { memoKind: 'CREDIT', name: 'Sales Return', accountId: '11' },
            { memoKind: 'CREDIT', name: 'Price Adjustment', accountId: '11' },
            { memoKind: 'DEBIT', name: 'Freight / Delivery Charge', accountId: '13' },
          ],
        },
        memoChart,
      ),
    ).toEqual([]);
  });

  it('suggests one new contra account shared by memo types with the same title', () => {
    const result = sanitizeMemoAccounts(
      {
        memoTypes: [
          { memoKind: 'CREDIT', name: 'Sales Return', parentId: '10', accountTitle: 'Sales Returns' },
          { memoKind: 'CREDIT', name: 'Damaged / Defective Goods', parentId: '10', accountTitle: 'sales  returns' },
          { memoKind: 'DEBIT', name: 'Freight / Delivery Charge', parentId: '13', accountTitle: 'Freight Income' },
        ],
      },
      memoChart,
    );
    expect(result).toHaveLength(2);
    expect(result[0].newAccount).toEqual(
      expect.objectContaining({
        parentId: '10',
        accountCode: '4000003',
        accountTitle: 'Sales Returns',
        accountNature: AccountNature.DEBIT,
        isPostingAccount: true,
      }),
    );
    expect(result[1]).toEqual({ memoKind: 'CREDIT', name: 'Damaged / Defective Goods', newAccount: result[0].newAccount });
  });
});

describe('recordNameFromTitle', () => {
  it('names a record for what it is instead of copying its account title', () => {
    expect(recordNameFromTitle('Service Revenues - Subscription', 'Service Revenues - Subscription')).toBe('Subscription');
    expect(recordNameFromTitle('Electricity', 'Electricity')).toBe('Electricity');
    expect(recordNameFromTitle('Monthly Subscription', 'Service Revenues - Subscription')).toBe('Monthly Subscription');
  });
});
