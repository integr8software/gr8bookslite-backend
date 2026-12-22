import { ChartAccountLevel, ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { buildNewAccountSuggestions, type NewAccountChartAccount } from './new-account-suggestions.util';

const account = (
  id: number,
  accountCode: string,
  accountTitle: string,
  accountType: ChartAccountType,
  accountLevel: ChartAccountLevel,
  parentAccountId: number | null,
): NewAccountChartAccount => ({
  id: BigInt(id),
  parentAccountId: parentAccountId === null ? null : BigInt(parentAccountId),
  accountCode,
  accountTitle,
  accountLevel,
  accountType,
  isPostingAccount: accountLevel === ChartAccountLevel.SPECIFIC,
  status: ChartAccountStatus.ACTIVE,
  deletedAt: null,
});

const chart = [
  account(1, '4000000', 'Revenues', ChartAccountType.REVENUE, ChartAccountLevel.MAJOR, null),
  account(2, '1150000', 'Tax Credit', ChartAccountType.ASSET, ChartAccountLevel.SUB2, null),
  account(3, '1150200', 'VAT Input Tax', ChartAccountType.ASSET, ChartAccountLevel.SPECIFIC, 2),
  account(4, '1150210', 'Deferred Input Vat', ChartAccountType.ASSET, ChartAccountLevel.SPECIFIC, 2),
];
const cwvat = 'TXM:CREDITABLE_WITHHOLDING_TAX_ACCOUNT';
const salesDiscount = 'DSM:SALES_DISCOUNT_PARENT';

describe('buildNewAccountSuggestions', () => {
  it('builds a coded account under a fitting group, and a group under a Major', () => {
    const suggestions = buildNewAccountSuggestions([cwvat, salesDiscount], chart, {
      accounts: [
        { role: cwvat, parentId: '2', accountTitle: 'Creditable Withholding VAT' },
        { role: salesDiscount, parentId: '1', accountTitle: 'Sales Discounts' },
      ],
    });
    expect(suggestions).toEqual([
      expect.objectContaining({ role: cwvat, accountCode: '1150220', parentCode: '1150000', isPostingAccount: true, accountLevel: ChartAccountLevel.SPECIFIC }),
      expect.objectContaining({ role: salesDiscount, parentCode: '4000000', isPostingAccount: false, accountLevel: ChartAccountLevel.SUB1 }),
    ]);
  });

  it('drops a wrong type, a posting parent, an unknown role, and offers an existing account with the same title', () => {
    const suggestions = buildNewAccountSuggestions([cwvat, salesDiscount], chart, {
      accounts: [
        { role: salesDiscount, parentId: '2', accountTitle: 'Sales Discounts' },
        { role: cwvat, parentId: '3', accountTitle: 'CWVAT' },
        { role: 'XX:NOPE', parentId: '2', accountTitle: 'Nope' },
        { role: cwvat, parentId: '2', accountTitle: 'vat input  tax' },
      ],
    });
    expect(suggestions).toEqual([{ role: cwvat, existingAccountId: '3', accountCode: '1150200', accountTitle: 'VAT Input Tax' }]);
  });

  it('offers an existing account AI found for the role, and drops one that does not fit', () => {
    const inputVat = 'TXM:INPUT_TAX_ACCOUNT';
    const suggestions = buildNewAccountSuggestions([inputVat, salesDiscount], chart, {
      accounts: [
        { role: inputVat, existingAccountId: '3' },
        { role: salesDiscount, existingAccountId: '3' },
      ],
    });
    expect(suggestions).toEqual([{ role: inputVat, existingAccountId: '3', accountCode: '1150200', accountTitle: 'VAT Input Tax' }]);
  });

  it('adds "<title> Group" for a group role when a posting account already has the title', () => {
    const withPosting = [...chart, account(5, '4000700', 'Sales Discounts', ChartAccountType.REVENUE, ChartAccountLevel.SPECIFIC, 1)];
    const suggestions = buildNewAccountSuggestions([salesDiscount], withPosting, {
      accounts: [{ role: salesDiscount, parentId: '1', accountTitle: 'Sales Discounts' }],
    });
    expect(suggestions).toEqual([
      expect.objectContaining({ role: salesDiscount, accountTitle: 'Sales Discounts Group', parentCode: '4000000', isPostingAccount: false }),
    ]);
  });

  it('does not offer a posting account that already fills a role, even when AI gives it twice', () => {
    const inputVat = 'TXM:INPUT_TAX_ACCOUNT';
    const withholdingVatPayable = 'TXM:WITHHOLDING_VAT_PAYABLE';
    expect(buildNewAccountSuggestions([inputVat], chart, { accounts: [{ role: inputVat, existingAccountId: '3' }] }, ['3'])).toEqual([]);
    expect(
      buildNewAccountSuggestions([inputVat, withholdingVatPayable], chart, {
        accounts: [
          { role: inputVat, existingAccountId: '3' },
          { role: withholdingVatPayable, existingAccountId: '3' },
        ],
      }).map((item) => item.role),
    ).toEqual([inputVat]);
  });

  it('builds a new Revolving Fund posting account under an asset group', () => {
    const revolvingFund = 'CD:REVOLVING_FUND';
    const suggestions = buildNewAccountSuggestions([revolvingFund], chart, {
      accounts: [{ role: revolvingFund, parentId: '2', accountTitle: 'Revolving Fund' }],
    });
    expect(suggestions).toEqual([
      expect.objectContaining({ role: revolvingFund, accountCode: '1150220', isPostingAccount: true, accountLevel: ChartAccountLevel.SPECIFIC }),
    ]);
  });
});
