import { resolveCashAdvanceTypeAccount } from './cash-advance-type-account';

describe('Cash Advance Type account resolution', () => {
  it('requires configuration and never searches for an employee fallback', async () => {
    const findFirst = jest.fn();
    await expect(resolveCashAdvanceTypeAccount({ chartAccount: { findFirst } } as never, 3, null)).rejects.toThrow('Configure an active Advance Account');
    expect(findFirst).not.toHaveBeenCalled();
  });

  it.each(['ASSET', 'EXPENSE', 'LIABILITY', 'EQUITY', 'REVENUE'])('accepts a posting %s account in the selected company', async (accountType) => {
    const account = { id: 8n, accountType, accountCode: '1130', accountTitle: 'Advances To Employees' };
    const findFirst = jest.fn().mockResolvedValue(account);
    await expect(resolveCashAdvanceTypeAccount({ chartAccount: { findFirst } } as never, 3, 8n)).resolves.toBe(account);
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 8n, companyId: 3, status: 'ACTIVE', deletedAt: null, isPostingAccount: true },
    });
  });

  it('rejects an unavailable account', async () => {
    const client = { chartAccount: { findFirst: jest.fn().mockResolvedValue(null) } };
    await expect(resolveCashAdvanceTypeAccount(client as never, 3, 8n)).rejects.toThrow('active posting account in this company');
  });
});
