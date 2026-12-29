import type { ChartAccount } from '#gr8neo/prisma/books';
import { buildPartyAccountingAccountOptions } from './party-accounting-account.util';
import { StandardDisbursementTypeTemplates } from '../../financial-setup/disbursement-types/seed/disbursement-type-defaults.seed';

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
      expect.objectContaining({ id: '902', accountTitle: 'Employee Reimbursement Payable', accountNumber: '2010004005' }),
    ]);
  });

  it('offers posting disbursement types for the employee payable field', () => {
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
    expect(result.accountOptions.employeePayableAccount.map((option) => option.id)).toEqual(['900', '901', '902']);
  });

  it('does not use a chart account ID when the payable Disbursement Type is missing', () => {
    const result = buildPartyAccountingAccountOptions([
      { id: 82n, accountCode: '2010004005', accountType: 'LIABILITY', isPostingAccount: true } as ChartAccount,
    ]);
    expect(result.defaultAccounts.employeePayableAccount).toBe('');
    expect(result.accountOptions.employeePayableAccount).toEqual([]);
  });

  it('resolves a custom payable type through the existing company account mapping', () => {
    const account = { id: 82n, accountCode: '2010004005', accountType: 'LIABILITY', isPostingAccount: true } as ChartAccount;
    const result = buildPartyAccountingAccountOptions(
      [account],
      [{ id: 904n, name: 'Custom Employee Payable', description: null, expenseCoa: account }],
      new Map([['EMPLOYEE_PAYABLE_ACCOUNT', 82n]]),
    );
    expect(result.defaultAccounts.employeePayableAccount).toBe('904');
  });

  it('uses the Default Accounts mapping for the default and its group for the options', () => {
    const group = { id: 70n, parentAccountId: null, isPostingAccount: false } as ChartAccount;
    const receivable = { id: 71n, parentAccountId: 70n, accountCode: 'AR-01', isPostingAccount: true } as ChartAccount;
    const other = { id: 72n, parentAccountId: null, accountCode: '1010103001', isPostingAccount: true } as ChartAccount;
    const result = buildPartyAccountingAccountOptions(
      [group, receivable, other],
      [],
      new Map([
        ['DEFAULT_RECEIVABLE_ACCOUNT', 71n],
        ['ACCOUNTS_RECEIVABLE_GROUP', 70n],
      ]),
    );
    expect(result.defaultAccounts.defaultReceivableAccount).toBe('71');
    expect(result.accountOptions.defaultReceivableAccount.map((option) => option.id)).toEqual(['71']);
  });

  it('leaves a default empty when its role is not mapped, even if the standard code exists', () => {
    const result = buildPartyAccountingAccountOptions([{ id: 72n, accountCode: '1010103001', isPostingAccount: true } as ChartAccount]);
    expect(result.defaultAccounts.defaultReceivableAccount).toBe('');
  });
  it('does not expose employee advance configuration', () => {
    const result = buildPartyAccountingAccountOptions([]);
    expect(result.defaultAccounts).not.toHaveProperty('employeeAdvanceAccount');
    expect(result.accountOptions).not.toHaveProperty('employeeAdvanceAccount');
  });
});
