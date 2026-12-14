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
        isPostingAccount: seeded!.accountLevel === ChartAccountLevel.SPECIFIC ? (('isPostingAccount' in seeded! && seeded.isPostingAccount) ?? true) : false,
      };
      expect(getAccountRoleIssue(entry, account)).toBeNull();
    },
  );
});
