import { ChartAccountType } from '#gr8neo/prisma/books';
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
