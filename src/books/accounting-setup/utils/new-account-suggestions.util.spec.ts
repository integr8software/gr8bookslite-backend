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

  describe('cash roles', () => {
    const revolvingFund = 'CD:REVOLVING_FUND';
    const cashOver = 'CD:CASH_OVER';
    const cashShort = 'CD:CASH_SHORT';
    const cashChart = [
      account(10, '1110000', 'Cash and Cash Equivalents', ChartAccountType.ASSET, ChartAccountLevel.SUB2, null),
      account(11, '1110100', 'Cash in Bank - PNB', ChartAccountType.ASSET, ChartAccountLevel.SPECIFIC, 10),
      account(12, '4100000', 'Other Income', ChartAccountType.REVENUE, ChartAccountLevel.SUB2, null),
      account(13, '6100000', 'Other Expenses', ChartAccountType.EXPENSE, ChartAccountLevel.SUB2, null),
      account(14, '6100100', 'Cash Over and Short', ChartAccountType.EXPENSE, ChartAccountLevel.SPECIFIC, 13),
    ];

    it('replaces a bank account picked for Revolving Fund with a new account in the same group', () => {
      expect(buildNewAccountSuggestions([revolvingFund], cashChart, { accounts: [{ role: revolvingFund, existingAccountId: '11' }] })).toEqual([
        expect.objectContaining({ role: revolvingFund, accountTitle: 'Revolving Fund', parentId: '10', isPostingAccount: true }),
      ]);
    });

    it('puts the new fund above a Cash in Bank group, not inside it', () => {
      const withBankGroup = [
        cashChart[0],
        account(16, '1110100', 'Cash in Bank', ChartAccountType.ASSET, ChartAccountLevel.SUB3, 10),
        account(17, '1110101', 'Cash in Bank - PNB', ChartAccountType.ASSET, ChartAccountLevel.SPECIFIC, 16),
      ];
      expect(buildNewAccountSuggestions([revolvingFund], withBankGroup, { accounts: [{ role: revolvingFund, existingAccountId: '17' }] })).toEqual([
        expect.objectContaining({ role: revolvingFund, accountTitle: 'Revolving Fund', parentId: '10' }),
      ]);
    });

    it('offers the existing Revolving Fund account when AI picked a bank account instead', () => {
      const withFund = [...cashChart, account(15, '1110200', 'Revolving Fund', ChartAccountType.ASSET, ChartAccountLevel.SPECIFIC, 10)];
      expect(buildNewAccountSuggestions([revolvingFund], withFund, { accounts: [{ role: revolvingFund, existingAccountId: '11' }] })).toEqual([
        expect.objectContaining({ role: revolvingFund, existingAccountId: '15' }),
      ]);
    });

    it('adds Cash Over under revenue and Cash Short under expense', () => {
      const suggestions = buildNewAccountSuggestions([cashOver, cashShort], cashChart, {
        accounts: [
          { role: cashOver, parentId: '12', accountTitle: 'Cash Over' },
          { role: cashShort, parentId: '13', accountTitle: 'Cash Short' },
        ],
      });
      expect(suggestions).toEqual([
        expect.objectContaining({ role: cashOver, accountType: ChartAccountType.REVENUE, parentId: '12' }),
        expect.objectContaining({ role: cashShort, accountType: ChartAccountType.EXPENSE, parentId: '13' }),
      ]);
    });

    it('turns an income account kept under an expense group into a new Cash Short account', () => {
      const mixed = [...cashChart, account(18, '6100200', 'Other Income', ChartAccountType.EXPENSE, ChartAccountLevel.SPECIFIC, 13)];
      expect(buildNewAccountSuggestions([cashShort], mixed, { accounts: [{ role: cashShort, existingAccountId: '18' }] })).toEqual([
        expect.objectContaining({ role: cashShort, accountTitle: 'Cash Short', parentId: '13' }),
      ]);
    });

    it('moves Cash Over out of an expense account and Cash Short out of a revenue group', () => {
      const suggestions = buildNewAccountSuggestions([cashOver, cashShort], cashChart, {
        accounts: [
          { role: cashOver, existingAccountId: '14' },
          { role: cashShort, parentId: '12', accountTitle: 'Cash Short' },
        ],
      });
      expect(suggestions).toEqual([
        expect.objectContaining({ role: cashOver, accountTitle: 'Cash Over', parentId: '12', accountType: ChartAccountType.REVENUE }),
        expect.objectContaining({ role: cashShort, parentId: '13', accountType: ChartAccountType.EXPENSE }),
      ]);
    });

    it('never puts Cash Short under cost of sales', () => {
      const withCost = [account(19, '5000000', 'Cost Of Sales/Services - General', ChartAccountType.EXPENSE, ChartAccountLevel.SUB1, null), ...cashChart];
      expect(buildNewAccountSuggestions([cashShort], withCost, { accounts: [{ role: cashShort, parentId: '19', accountTitle: 'Cash Short' }] })).toEqual([
        expect.objectContaining({ role: cashShort, parentId: '13' }),
      ]);
    });

    it('drops Cash Over when the chart has no revenue group', () => {
      const noRevenue = cashChart.filter((item) => item.accountType !== ChartAccountType.REVENUE);
      expect(buildNewAccountSuggestions([cashOver], noRevenue, { accounts: [{ role: cashOver, existingAccountId: '14' }] })).toEqual([]);
    });
  });
});
