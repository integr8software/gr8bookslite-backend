import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { SystemAccountGroupTags } from '../../financial-setup/chart-of-accounts/utils/system-account-groups.util';
import { recommendByGroupTags, recordsFromRows, sanitizeAiRecommendations, type SetupAccount } from './accounting-setup-recommendations.util';

const account = (
  id: number,
  accountTitle: string,
  accountType: ChartAccountType,
  isPostingAccount: boolean,
  accountGroup: string[] | null = null,
): SetupAccount => ({
  id: BigInt(id),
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
          { name: 'Wrong type', accountId: '3' },
        ],
      },
      accounts,
    );

    expect(result.mappings).toContainEqual({ moduleCode: 'DSM', accountRole: 'SALES_DISCOUNT_PARENT', chartAccountId: '2' });
    expect(result.records.disbursementTypes).toEqual([{ name: 'Rent', expenseCoaId: '4' }]);
    expect(result.records.collectionTypes).toEqual([]);
  });

  it('sorts an uploaded list without AI by the account code or title in each row', () => {
    const records = recordsFromRows(
      [
        ['Office rent', 'C4'],
        ['Consulting fee', 'consulting services'],
        ['Unknown', 'X9'],
        ['VAT', 'C5'],
      ],
      accounts,
    );

    expect(records).toEqual({
      disbursementTypes: [{ name: 'Office rent', expenseCoaId: '4' }],
      collectionTypes: [],
      services: [{ name: 'Consulting fee', revenueCoaId: '6' }],
    });
  });
});
