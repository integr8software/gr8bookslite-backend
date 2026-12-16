import { ChartAccountLevel } from '#gr8neo/prisma/books';
import { validateChartAccountImport, type ChartAccountImportRow } from './chart-account-import.util';

const row = (rowNumber: number, values: Partial<ChartAccountImportRow>): ChartAccountImportRow => ({
  rowNumber,
  accountLevel: 'SPECIFIC',
  accountType: 'ASSET',
  accountNature: 'DEBIT',
  ...values,
});

describe('validateChartAccountImport', () => {
  it('keeps uploaded codes and orders parents before children', () => {
    const { accounts, failures } = validateChartAccountImport([
      row(2, { accountCode: 'CASH-01', accountTitle: 'Cash on Hand', parentAccountCode: 'CASH' }),
      row(3, { accountCode: 'CASH', accountTitle: 'Cash', parentAccountCode: 'ASSETS', accountLevel: 'SUB 1', isPostingAccount: 'No' }),
      row(4, { accountCode: 'ASSETS', accountTitle: 'Assets', accountLevel: 'major' }),
    ]);

    expect(failures).toEqual([]);
    expect(accounts.map((account) => account.accountCode)).toEqual(['ASSETS', 'CASH', 'CASH-01']);
    expect(accounts[0]).toMatchObject({ accountLevel: ChartAccountLevel.MAJOR, isPostingAccount: false, parentAccountCode: null });
    expect(accounts[2]).toMatchObject({ accountLevel: ChartAccountLevel.SPECIFIC, isPostingAccount: true });
  });

  it('reports every problem with its row number', () => {
    const { accounts, failures } = validateChartAccountImport([
      row(2, { accountCode: 'A', accountTitle: 'Assets', accountLevel: 'MAJOR' }),
      row(3, { accountCode: 'A', accountTitle: 'Duplicate', accountLevel: 'MAJOR' }),
      row(4, { accountCode: 'B', accountTitle: '', accountType: 'CASH' }),
      row(5, { accountCode: 'C', accountTitle: 'Orphan', parentAccountCode: 'Z' }),
      row(6, { accountCode: 'D', accountTitle: 'Posting group', accountLevel: 'SUB1', isPostingAccount: 'yes', parentAccountCode: 'A' }),
      row(7, { accountCode: 'E', accountTitle: 'No parent', accountLevel: 'SUB2' }),
    ]);

    expect(accounts.map((account) => account.accountCode)).toEqual(['A']);
    expect(failures).toEqual([
      { row: 3, message: 'Account Code A is already used on row 2.' },
      { row: 4, message: 'Account Title is required.' },
      { row: 4, message: 'Account Type must be one of ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE.' },
      { row: 5, message: 'Parent Z is not in the file.' },
      { row: 6, message: 'Only Specific accounts can be posting accounts.' },
      { row: 7, message: 'Only Major Account can omit a parent.' },
    ]);
  });

  it('rejects an account whose type differs from its parent, and keeps the report alias', () => {
    const { accounts, failures } = validateChartAccountImport([
      row(1, { accountCode: 'M', accountTitle: 'Expenses', accountLevel: 'MAJOR', accountType: 'EXPENSE', isPostingAccount: 'No' }),
      row(2, {
        accountCode: 'X',
        accountTitle: 'Other Income and Expense',
        accountLevel: 'SUB1',
        parentAccountCode: 'M',
        accountType: 'EXPENSE',
        isPostingAccount: 'No',
      }),
      row(3, { accountCode: 'X1', accountTitle: 'Other Income', parentAccountCode: 'X', accountType: 'REVENUE', accountNature: 'CREDIT' }),
      row(4, { accountCode: 'X2', accountTitle: 'Interest Expense', parentAccountCode: 'X', accountType: 'EXPENSE', reportAlias: ' Interest ' }),
    ]);

    expect(failures).toEqual([{ row: 3, message: 'Account type must match the parent account (EXPENSE).' }]);
    expect(accounts.find((account) => account.accountCode === 'X2')?.reportAlias).toBe('Interest');
  });

  // Decision 2026-12-15: a chart shaped like the standard one (a skipped level) uploads as it is.
  it('accepts a Sub Account 3 directly under a Sub Account 1', () => {
    const { failures } = validateChartAccountImport([
      row(2, { accountCode: '2000000000', accountTitle: 'Liabilities', accountLevel: 'MAJOR', accountType: 'LIABILITY', accountNature: 'CREDIT' }),
      row(3, {
        accountCode: '2010000000',
        accountTitle: 'Current Liabilities',
        accountLevel: 'SUB1',
        parentAccountCode: '2000000000',
        accountType: 'LIABILITY',
        accountNature: 'CREDIT',
        isPostingAccount: 'No',
      }),
      row(4, {
        accountCode: '2010001000',
        accountTitle: 'Accounts Payables',
        accountLevel: 'SUB3',
        parentAccountCode: '2010000000',
        accountType: 'LIABILITY',
        accountNature: 'CREDIT',
        isPostingAccount: 'No',
      }),
      row(5, {
        accountCode: '2010001001',
        accountTitle: 'Accounts Payable - Trade',
        parentAccountCode: '2010001000',
        accountType: 'LIABILITY',
        accountNature: 'CREDIT',
      }),
    ]);

    expect(failures).toEqual([]);
  });

  it('rejects a child under a posting account and a parent loop', () => {
    const { failures } = validateChartAccountImport([
      row(2, { accountCode: 'P', accountTitle: 'Posting', accountLevel: 'MAJOR', isPostingAccount: 'No' }),
      row(3, { accountCode: 'S', accountTitle: 'Specific', parentAccountCode: 'P' }),
      row(4, { accountCode: 'X', accountTitle: 'Under posting', parentAccountCode: 'S' }),
      row(5, { accountCode: 'L1', accountTitle: 'Loop 1', accountLevel: 'SUB1', parentAccountCode: 'L2', isPostingAccount: 'no' }),
      row(6, { accountCode: 'L2', accountTitle: 'Loop 2', accountLevel: 'SUB1', parentAccountCode: 'L1', isPostingAccount: 'no' }),
    ]);

    expect(failures.map((failure) => failure.row)).toEqual(expect.arrayContaining([4, 5, 6]));
    expect(failures.find((failure) => failure.row === 4)?.message).toBe('Parent S is a posting account and cannot have child accounts.');
  });

  it('refuses an active account under an inactive parent', () => {
    const { failures } = validateChartAccountImport([
      row(2, { accountCode: 'A', accountTitle: 'Assets', accountLevel: 'MAJOR', status: 'INACTIVE' }),
      row(3, { accountCode: 'A1', accountTitle: 'Cash', accountLevel: 'SUB1', parentAccountCode: 'A', isPostingAccount: 'No' }),
    ]);

    expect(failures).toEqual([{ row: 3, message: 'Parent A is inactive. Set this account to INACTIVE, or make the parent ACTIVE.' }]);
  });
});
