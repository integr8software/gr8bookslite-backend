import { validateChartAccountImport } from './chart-account-import.util';
import { addMissingSubGroups, transformChartWorkbookRows, type WorkbookRow } from './chart-workbook-transform.util';

// Shape of a legacy export: no parent column, its own words for type, posting and status.
const legacyRow = (rowNumber: number, code: string, title: string, kind: 'Grouping' | 'Posting', type: string, status = 'Active'): WorkbookRow => ({
  rowNumber,
  cells: { AccountCode: code, AccountTitle: title, AccountNature: 'Debit', Class: kind, Status: status, Type: type },
});

const legacyMapping = {
  columns: {
    accountCode: 'AccountCode',
    accountTitle: 'AccountTitle',
    accountNature: 'AccountNature',
    isPostingAccount: 'Class',
    status: 'Status',
    accountType: 'Type',
  },
  values: { isPostingAccount: { Grouping: 'No', Posting: 'Yes' }, accountNature: { Debit: 'DEBIT' } },
};

describe('transformChartWorkbookRows', () => {
  it('builds parents from codes, levels from the tree and keeps Inactive accounts inactive', () => {
    const rows = transformChartWorkbookRows(
      [
        legacyRow(2, '1000000', 'ASSETS', 'Grouping', 'ASSETS'),
        legacyRow(3, '1100000', 'CURRENT ASSETS', 'Grouping', 'ASSETS'),
        legacyRow(4, '1108501', 'Accum Amort - Software', 'Posting', 'Assets'),
        legacyRow(5, '1110000', 'Cash and Cash Equivalents', 'Grouping', 'ASSETS'),
        legacyRow(6, '1110020', 'Cash on Hand', 'Posting', 'Assets'),
        legacyRow(7, '1110200', 'Cash in Bank - Maybank', 'Posting', '', 'Inactive'),
      ],
      legacyMapping,
    );

    expect(rows.map((row) => [row.accountCode, row.parentAccountCode, row.accountLevel, row.isPostingAccount])).toEqual([
      ['1000000', '', 'MAJOR', 'No'],
      ['1100000', '1000000', 'SUB1', 'No'],
      ['1108501', '1100000', 'SPECIFIC', 'Yes'],
      ['1110000', '1100000', 'SUB2', 'No'],
      ['1110020', '1110000', 'SPECIFIC', 'Yes'],
      ['1110200', '1110000', 'SPECIFIC', 'Yes'],
    ]);
    // A blank type comes from the parent; nature from the file.
    expect(rows[5]).toMatchObject({ accountType: 'ASSET', accountNature: 'DEBIT', status: 'INACTIVE' });

    const { accounts, failures } = validateChartAccountImport(rows);
    expect(failures).toEqual([]);
    expect(accounts.find((account) => account.accountCode === '1110200')?.status).toBe('INACTIVE');
  });

  it('makes leaves posting accounts when the file has no posting column', () => {
    const rows = transformChartWorkbookRows(
      [
        { rowNumber: 2, cells: { Code: '5000', Title: 'Expenses', Kind: 'Expenses' } },
        { rowNumber: 3, cells: { Code: '5100', Title: 'Rent', Kind: '' } },
      ],
      { columns: { accountCode: 'Code', accountTitle: 'Title', accountType: 'Kind' }, values: {} },
    );

    expect(rows).toEqual([
      expect.objectContaining({ accountCode: '5000', accountLevel: 'MAJOR', isPostingAccount: 'No', accountType: 'EXPENSE', accountNature: 'DEBIT' }),
      expect.objectContaining({ accountCode: '5100', parentAccountCode: '5000', accountLevel: 'SPECIFIC', isPostingAccount: 'Yes', accountType: 'EXPENSE' }),
    ]);
  });

  it('reads plural and income type names', () => {
    const rows = transformChartWorkbookRows(
      ['LIABILITIES', 'Equity', 'REVENUES', 'Income', 'Expenses', '--Select Type--'].map((type, index) => ({
        rowNumber: index + 2,
        cells: { Code: String(index + 1), Title: type, Type: type },
      })),
      { columns: { accountCode: 'Code', accountTitle: 'Title', accountType: 'Type' }, values: {} },
    );

    expect(rows.map((row) => row.accountType)).toEqual(['LIABILITY', 'EQUITY', 'REVENUE', 'REVENUE', 'EXPENSE', '']);
  });

  it('takes levels from the file parents when the file has no level column', () => {
    const rows = transformChartWorkbookRows(
      [
        { rowNumber: 2, cells: { Code: 'A', Parent: '', Title: 'Assets', Type: 'Asset' } },
        { rowNumber: 3, cells: { Code: 'A-1', Parent: 'A', Title: 'Cash', Type: 'Asset' } },
        { rowNumber: 4, cells: { Code: 'A-1-1', Parent: 'A-1', Title: 'Cash on Hand', Type: 'Asset' } },
      ],
      { columns: { accountCode: 'Code', parentAccountCode: 'Parent', accountTitle: 'Title', accountType: 'Type' }, values: {} },
    );

    expect(rows.map((row) => [row.parentAccountCode, row.accountLevel, row.isPostingAccount])).toEqual([
      ['', 'MAJOR', 'No'],
      ['A', 'SUB1', 'No'],
      ['A-1', 'SPECIFIC', 'Yes'],
    ]);
    expect(validateChartAccountImport(rows).failures).toEqual([]);
  });

  it('does not nest a row under a prefix group at a lower file level', () => {
    const level = (rowNumber: number, code: string, kind: 'Grouping' | 'Posting', group: string): WorkbookRow => ({
      rowNumber,
      cells: { ...legacyRow(rowNumber, code, code, kind, 'Assets').cells, AccountGroup: group },
    });
    const rows = transformChartWorkbookRows(
      [
        level(2, '1000000', 'Grouping', 'Account Type'),
        level(3, '1100000', 'Grouping', 'Account Sub Type'),
        level(4, '1110000', 'Grouping', 'Category'),
        level(5, '1110010', 'Posting', 'Sub Account'),
        level(6, '1118000', 'Grouping', 'Account Sub Type'),
        level(7, '1130000', 'Grouping', 'Category'),
        level(8, '1131000', 'Grouping', 'Category'),
      ],
      {
        columns: { ...legacyMapping.columns, accountLevel: 'AccountGroup' },
        values: {
          ...legacyMapping.values,
          accountLevel: { 'Account Type': 'MAJOR', 'Account Sub Type': 'SUB1', Category: 'SUB2', 'Sub Account': 'SPECIFIC' },
        },
      },
    );

    expect(rows.map((row) => [row.accountCode, row.parentAccountCode, row.accountLevel])).toEqual([
      ['1000000', '', 'MAJOR'],
      ['1100000', '1000000', 'SUB1'],
      ['1110000', '1100000', 'SUB2'],
      ['1110010', '1110000', 'SPECIFIC'],
      ['1118000', '1100000', 'SUB2'],
      ['1130000', '1100000', 'SUB2'],
      ['1131000', '1130000', 'SUB3'],
    ]);
  });

  it('reads titles from one column per level and ignores a level column that only top rows fill', () => {
    const row = (rowNumber: number, code: string, cells: Record<string, string>): WorkbookRow => ({
      rowNumber,
      cells: { Code: code, Type: 'Assets', Nature: 'Debit', ...cells },
    });
    const rows = transformChartWorkbookRows(
      [
        row(2, '10000000', { AccountType: 'Assets' }),
        row(3, '11000000', { AccountSubType: 'Current Assets' }),
        row(4, '11100000', { Category: 'Cash and Cash Equivalents' }),
        row(5, '11100100', { Description: 'Petty Cash Fund', DefaultAccount: 'Petty Cash Fund' }),
      ],
      {
        columns: { accountCode: 'Code', accountTitle: 'Description', accountLevel: 'AccountType', accountType: 'Type', accountNature: 'Nature' },
        values: { accountLevel: { Assets: 'MAJOR' }, accountNature: { Debit: 'DEBIT' } },
      },
    );

    expect(rows.map((item) => [item.accountCode, item.accountTitle, item.parentAccountCode, item.accountLevel, item.isPostingAccount])).toEqual([
      ['10000000', 'Assets', '', 'MAJOR', 'No'],
      ['11000000', 'Current Assets', '10000000', 'SUB1', 'No'],
      ['11100000', 'Cash and Cash Equivalents', '11000000', 'SUB2', 'No'],
      ['11100100', 'Petty Cash Fund', '11100000', 'SPECIFIC', 'Yes'],
    ]);
  });

  it('keeps the parent column when the file has one', () => {
    const rows = transformChartWorkbookRows([{ rowNumber: 2, cells: { Code: 'A-1', Parent: 'A', Title: 'Cash', Level: 'Sub Account' } }], {
      columns: { accountCode: 'Code', accountTitle: 'Title', parentAccountCode: 'Parent', accountLevel: 'Level' },
      values: { accountLevel: { 'Sub Account': 'SPECIFIC' } },
    });

    expect(rows[0]).toMatchObject({ parentAccountCode: 'A', accountLevel: 'SPECIFIC', status: 'ACTIVE' });
  });
});

describe('addMissingSubGroups', () => {
  // A legacy chart that posts straight under its top group, as in an old-system export.
  const rows = () =>
    transformChartWorkbookRows(
      [
        legacyRow(2, '5000000', 'Cost Of Sales', 'Grouping', 'Expenses'),
        legacyRow(3, '5010100', 'Salaries', 'Posting', 'Expenses'),
        legacyRow(4, '5010200', 'Rent', 'Posting', 'Expenses'),
        legacyRow(5, '5800000', 'Provision for Income Tax', 'Grouping', 'Expenses'),
        legacyRow(6, '5800100', 'Provision for Income Tax', 'Posting', 'Expenses'),
      ],
      legacyMapping,
    );

  it('adds one Sub Account 1 group under each major with Specific children, coded like its siblings', () => {
    const before = validateChartAccountImport(rows());
    expect(before.failures.map((failure) => failure.message)).toContain('Specific Account cannot be created under Major Account.');

    const { rows: fixed, addedRowNumbers } = addMissingSubGroups(rows());

    expect(addedRowNumbers).toEqual([7]);
    expect(fixed.map((row) => [row.accountCode, row.parentAccountCode, row.accountLevel])).toEqual([
      ['5000000', '', 'MAJOR'],
      ['5900000', '5000000', 'SUB1'],
      ['5010100', '5900000', 'SPECIFIC'],
      ['5010200', '5900000', 'SPECIFIC'],
      ['5800000', '5000000', 'SUB1'],
      ['5800100', '5800000', 'SPECIFIC'],
    ]);
    expect(fixed[1]).toMatchObject({ accountTitle: 'Cost Of Sales - General', accountType: 'EXPENSE', isPostingAccount: 'No', status: 'ACTIVE' });
    expect(validateChartAccountImport(fixed).failures).toEqual([]);
  });

  it('uses the chosen suffix and title, and skips codes already taken', () => {
    const taken = [...rows(), { ...rows()[0], rowNumber: 9, accountCode: '5000000-X', accountLevel: 'SUB1', parentAccountCode: '5000000' }];
    const { rows: fixed } = addMissingSubGroups(taken, { titleTemplate: 'Other {title}', codeMode: 'SUFFIX', codeSuffix: '-X' });

    expect(fixed.find((row) => row.rowNumber === 10)).toMatchObject({ accountCode: '5000000-X2', accountTitle: 'Other Cost Of Sales' });
  });
});
