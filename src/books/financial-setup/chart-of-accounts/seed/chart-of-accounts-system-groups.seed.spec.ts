import { ChartAccountLevel, ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { getAccountRoleIssue } from '../utils/system-account-groups.util';
import { StandardDefaultChartAccounts } from './chart-of-accounts-defaults.seed';
import { StandardDefaultAccountMappings } from './chart-of-accounts-system-groups.seed';

describe('standard default account mappings', () => {
  it('maps the sales creditable withholding tax to the receivable (asset) account', () => {
    const mapping = StandardDefaultAccountMappings.find((entry) => entry.moduleCode === 'TXM' && entry.accountRole === 'CREDITABLE_WITHHOLDING_TAX_ACCOUNT');
    expect(mapping?.accountCode).toBe('1010104008');
    const account = StandardDefaultChartAccounts.find((entry) => entry.accountCode === mapping?.accountCode);
    expect(account?.accountType).toBe(ChartAccountType.ASSET);
  });

  it('maps input VAT to the asset account', () => {
    const mapping = StandardDefaultAccountMappings.find((entry) => entry.moduleCode === 'TXM' && entry.accountRole === 'INPUT_TAX_ACCOUNT');
    const account = StandardDefaultChartAccounts.find((entry) => entry.accountCode === mapping?.accountCode);
    expect(account?.accountTitle).toBe('Input VAT');
    expect(account?.accountType).toBe(ChartAccountType.ASSET);
  });
});

describe('standard chart template', () => {
  it('has no depreciation for land, which does not depreciate', () => {
    expect(StandardDefaultChartAccounts.filter((entry) => /depreciation/i.test(entry.accountTitle) && /\bland\b/i.test(entry.accountTitle))).toEqual([]);
  });

  it('has unique titles among posting accounts', () => {
    const titles = StandardDefaultChartAccounts.filter((entry) => 'isPostingAccount' in entry && entry.isPostingAccount).map((entry) =>
      entry.accountTitle.toLowerCase(),
    );
    expect(titles.filter((title, index) => titles.indexOf(title) !== index)).toEqual([]);
  });

  it('has unique codes and every parent in the template', () => {
    const codes = StandardDefaultChartAccounts.map((entry) => entry.accountCode);
    expect(new Set(codes).size).toBe(codes.length);
    const missingParents = StandardDefaultChartAccounts.filter((entry) => 'parentAccountCode' in entry && !codes.includes(entry.parentAccountCode));
    expect(missingParents).toEqual([]);
  });
});

describe('account role catalog', () => {
  it('lists each role once', () => {
    const keys = StandardDefaultAccountMappings.map((entry) => `${entry.moduleCode}:${entry.accountRole}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each(StandardDefaultAccountMappings.map((entry) => [`${entry.moduleCode}:${entry.accountRole}`, entry] as const))(
    'seeds %s to a standard account that meets the role rules',
    (_key, entry) => {
      const seeded = StandardDefaultChartAccounts.find((account) => account.accountCode === entry.accountCode);
      expect(seeded).toBeDefined();
      const account = {
        status: ChartAccountStatus.ACTIVE,
        deletedAt: null,
        accountType: seeded!.accountType,
        accountLevel: seeded!.accountLevel,
        isPostingAccount: seeded!.accountLevel === ChartAccountLevel.SPECIFIC ? (('isPostingAccount' in seeded! && seeded.isPostingAccount) ?? true) : false,
      };
      expect(getAccountRoleIssue(entry, account)).toBeNull();
    },
  );
});

describe('getAccountRoleIssue for parent roles', () => {
  it('rejects a Major account, since posting accounts are created right under the group', () => {
    const salesParent = StandardDefaultAccountMappings.find((entry) => entry.moduleCode === 'IC' && entry.accountRole === 'SALES_PARENT')!;
    const group = { status: ChartAccountStatus.ACTIVE, deletedAt: null, accountType: ChartAccountType.REVENUE, isPostingAccount: false };
    expect(getAccountRoleIssue(salesParent, { ...group, accountLevel: ChartAccountLevel.MAJOR })).toBe('must be a group below a Major account');
    expect(getAccountRoleIssue(salesParent, { ...group, accountLevel: ChartAccountLevel.SUB1 })).toBeNull();
  });
});
