import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { SystemAccountGroupTags } from '../../financial-setup/chart-of-accounts/utils/system-account-groups.util';
import {
  recommendByGroupTags,
  recordNameFromTitle,
  recordsFromRows,
  sanitizeAiRecommendations,
  sanitizeAiRecords,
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

  it('never prefills a bank account for a cash fund, or an expense account for Cash Over', () => {
    const cash = [
      account(20, 'Cash in Bank - PNB', ChartAccountType.ASSET, true),
      account(21, 'Petty Cash Fund', ChartAccountType.ASSET, true),
      account(22, 'Cash Over and Short', ChartAccountType.EXPENSE, true),
    ];
    const { mappings } = sanitizeAiRecommendations(
      {
        mappings: [
          { role: 'CD:REVOLVING_FUND', accountId: '20' },
          { role: 'CD:PETTY_CASH_FUND', accountId: '21' },
          { role: 'CD:CASH_OVER', accountId: '22' },
          { role: 'CD:CASH_SHORT', accountId: '22' },
        ],
      },
      cash,
    );
    expect(mappings).toEqual([
      { moduleCode: 'CD', accountRole: 'PETTY_CASH_FUND', chartAccountId: '21' },
      { moduleCode: 'CD', accountRole: 'CASH_SHORT', chartAccountId: '22' },
    ]);
  });

  it('keeps Petty Cash Fund out of Revolving Fund, and Bank Charges out of Cash Short', () => {
    const cash = [account(21, 'Petty Cash Fund', ChartAccountType.ASSET, true), account(23, 'Bank Charges', ChartAccountType.EXPENSE, true)];
    const { mappings } = sanitizeAiRecommendations(
      {
        mappings: [
          { role: 'CD:PETTY_CASH_FUND', accountId: '21' },
          { role: 'CD:REVOLVING_FUND', accountId: '21' },
          { role: 'CD:CASH_SHORT', accountId: '23' },
        ],
      },
      cash,
    );
    expect(mappings).toEqual([{ moduleCode: 'CD', accountRole: 'PETTY_CASH_FUND', chartAccountId: '21' }]);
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

describe('recordNameFromTitle', () => {
  it('names a record for what it is instead of copying its account title', () => {
    expect(recordNameFromTitle('Service Revenues - Subscription', 'Service Revenues - Subscription')).toBe('Subscription');
    expect(recordNameFromTitle('Electricity', 'Electricity')).toBe('Electricity');
    expect(recordNameFromTitle('Monthly Subscription', 'Service Revenues - Subscription')).toBe('Monthly Subscription');
  });
});
