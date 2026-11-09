import type { ChartAccount } from '#gr8neo/prisma/books';
import { buildPartyAccountingAccountOptions } from './party-accounting-account.util';
import { StandardDisbursementTypeTemplates } from '../../disbursement-type/seed/disbursement-type-defaults.seed';

describe('buildPartyAccountingAccountOptions', () => {
  it('seeds the employee reimbursement type against the existing employee payable liability', () => {
    expect(StandardDisbursementTypeTemplates).toContainEqual({ name: 'Employee Reimbursement Payable', expenseAccountCode: '2010004005' });
  });

  it('uses the payable disbursement type ID for the default and options', () => {
    const account = {
      id: 82n,
      accountCode: '2010004005',
      accountTitle: 'Due to Employees',
      accountNature: 'CREDIT',
      accountType: 'LIABILITY',
      isPostingAccount: true,
      status: 'ACTIVE',
    } as ChartAccount;
    const result = buildPartyAccountingAccountOptions(
      [account],
      [{ id: 902n, name: 'Employee Reimbursement Payable', description: null, expenseCoa: account }],
    );
    expect(result.defaultAccounts.employeePayableAccount).toBe('902');
    expect(result.accountOptions.employeePayableAccount).toEqual([
      expect.objectContaining({ id: '902', accountName: 'Employee Reimbursement Payable', accountNumber: '2010004005' }),
    ]);
  });

  it('offers the same disbursement types for both employee fields across account types', () => {
    const accounts = [
      { id: 80n, accountType: 'EXPENSE', isPostingAccount: true },
      { id: 81n, accountType: 'ASSET', isPostingAccount: true },
      { id: 82n, accountType: 'LIABILITY', isPostingAccount: true },
      { id: 83n, accountType: 'LIABILITY', isPostingAccount: false },
    ] as ChartAccount[];
    const result = buildPartyAccountingAccountOptions(
      [],
      [
        ...accounts.map((account, index) => ({ id: BigInt(index + 900), name: 'Custom type', description: null, expenseCoa: account })),
        { id: 904n, name: 'Unlinked type', description: null, expenseCoa: null },
      ],
    );
    expect(result.accountOptions.employeeAdvanceAccount.map((option) => option.id)).toEqual(['900', '901', '902']);
    expect(result.accountOptions.employeePayableAccount).toEqual(result.accountOptions.employeeAdvanceAccount);
  });

  it('does not use a chart account ID when the payable Disbursement Type is missing', () => {
    const result = buildPartyAccountingAccountOptions([
      { id: 82n, accountCode: '2010004005', accountType: 'LIABILITY', isPostingAccount: true } as ChartAccount,
    ]);
    expect(result.defaultAccounts.employeePayableAccount).toBe('');
    expect(result.accountOptions.employeePayableAccount).toEqual([]);
    expect(result.defaultAccounts.employeeAdvanceAccount).toBe('');
    expect(result.accountOptions.employeeAdvanceAccount).toEqual([]);
  });

  it('resolves a custom payable type through the existing company account mapping', () => {
    const account = { id: 82n, accountCode: '2010004005', accountType: 'LIABILITY', isPostingAccount: true } as ChartAccount;
    const result = buildPartyAccountingAccountOptions([account], [{ id: 904n, name: 'Custom Employee Payable', description: null, expenseCoa: account }]);
    expect(result.defaultAccounts.employeePayableAccount).toBe('904');
  });
  it('uses the disbursement type ID for the employee advance default and options', () => {
    const account = {
      id: 81n,
      accountCode: '1010103004',
      accountTitle: 'Advances to Employees',
      accountNature: 'DEBIT',
      accountType: 'ASSET',
      isPostingAccount: true,
      status: 'ACTIVE',
    } as ChartAccount;

    const result = buildPartyAccountingAccountOptions([account], [{ id: 901n, name: 'Advances To Employees', description: null, expenseCoa: account }]);

    expect(result.defaultAccounts.employeeAdvanceAccount).toBe('901');
    expect(result.accountOptions.employeeAdvanceAccount).toEqual([
      expect.objectContaining({ id: '901', accountName: 'Advances To Employees', accountNumber: '1010103004' }),
    ]);
  });
});
