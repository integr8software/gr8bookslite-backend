import type { ChartAccount } from '@prisma/client';
import { buildPartyAccountingAccountOptions } from './party-accounting-account.util';

describe('buildPartyAccountingAccountOptions', () => {
  it('uses the disbursement type ID for the employee advance default and options', () => {
    const account = {
      id: 81n,
      accountCode: '1010103004',
      accountTitle: 'Advances to Employees',
      accountNature: 'DEBIT',
      accountType: 'ASSET',
      status: 'ACTIVE',
    } as ChartAccount;

    const result = buildPartyAccountingAccountOptions([account], [
      { id: 901n, name: 'Advances To Employees', description: null, expenseCoa: account },
    ]);

    expect(result.defaultAccounts.employeeAdvanceAccount).toBe('901');
    expect(result.accountOptions.employeeAdvanceAccount).toEqual([
      expect.objectContaining({ id: '901', accountName: 'Advances To Employees', accountNumber: '1010103004' }),
    ]);
  });
});
