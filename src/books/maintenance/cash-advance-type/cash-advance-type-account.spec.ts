import { resolveCashAdvanceTypeAccount } from './cash-advance-type-account';

describe('Cash Advance Type account resolution', () => {
  it('requires configuration and never searches for an employee fallback', async () => {
    const findFirst = jest.fn();
    await expect(resolveCashAdvanceTypeAccount({ defaultAccount: { findFirst } } as never, 3, null)).rejects.toThrow('Configure an active Advance Account');
    expect(findFirst).not.toHaveBeenCalled();
  });

  it.each(['ASSET', 'EXPENSE', 'LIABILITY', 'EQUITY', 'REVENUE'])('accepts a posting %s account in the selected company', async (accountType) => {
    const mapping = { id: 6n, expenseCoa: { id: 8n, accountType } };
    const findFirst = jest.fn().mockResolvedValue(mapping);
    await expect(resolveCashAdvanceTypeAccount({ defaultAccount: { findFirst } } as never, 3, 6n)).resolves.toBe(mapping);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: 6n,
        companyId: 3,
        type: 'EXPENSE',
        status: 'ACTIVE',
        deletedAt: null,
        expenseCoa: { companyId: 3, status: 'ACTIVE', deletedAt: null, isPostingAccount: true },
      },
      include: { expenseCoa: true },
    });
  });

  it.each([null, { id: 6n, expenseCoa: null }])('rejects an unavailable or unlinked mapping', async (mapping) => {
    const client = { defaultAccount: { findFirst: jest.fn().mockResolvedValue(mapping) } };
    await expect(resolveCashAdvanceTypeAccount(client as never, 3, 6n)).rejects.toThrow('active posting account in this company');
  });
});
