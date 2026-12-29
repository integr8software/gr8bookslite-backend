import type { ChartAccountImportRow } from './chart-account-import.util';
import { suggestChartFixes, suggestChartMapping } from './chart-preview-suggestions.util';
import { transformChartWorkbookRows } from './chart-workbook-transform.util';

const row = (rowNumber: number, accountCode: string, accountTitle: string, extra: Partial<ChartAccountImportRow> = {}): ChartAccountImportRow => ({
  rowNumber,
  accountCode,
  accountTitle,
  parentAccountCode: '',
  accountLevel: 'SPECIFIC',
  accountType: 'EXPENSE',
  accountNature: 'DEBIT',
  isPostingAccount: 'Yes',
  contraAccount: 'No',
  ...extra,
});

describe('suggestChartFixes', () => {
  const rows = [
    row(1, '5000000', 'Expenses', { accountLevel: 'MAJOR', isPostingAccount: 'No' }),
    row(2, '5900000', 'Expenses - General', { accountLevel: 'SUB1', isPostingAccount: 'No', parentAccountCode: '5000000' }),
    row(3, '5100000', 'Operating', { accountLevel: 'SUB1', isPostingAccount: 'No', parentAccountCode: '5000000' }),
    row(4, '6110800', 'Transportation And Travel'),
    row(5, '1120101', 'Allowance for Doubtful Accounts', { accountType: 'ASSET', parentAccountCode: '1120000' }),
    row(6, '2110000', 'Payables', { accountType: 'LIABILITY', accountNature: 'DEBIT', parentAccountCode: '2000000' }),
    row(7, '5006000', 'Rice Allowance', { parentAccountCode: '5900000' }),
  ];

  it('suggests a group below the Major as parent for an orphan, and the AI pick when it is a candidate', () => {
    expect(suggestChartFixes(rows).find((item) => item.row === 4)?.changes).toEqual({ parentAccountCode: '5900000' });
    const ai = suggestChartFixes(rows, { parents: [{ row: 4, parentAccountCode: '5100000' }] });
    expect(ai.find((item) => item.row === 4)?.changes).toEqual({ parentAccountCode: '5100000' });
    const invalid = suggestChartFixes(rows, { parents: [{ row: 4, parentAccountCode: '9999999' }] });
    expect(invalid.find((item) => item.row === 4)?.changes).toEqual({ parentAccountCode: '5900000' });
  });

  it('suggests contra and nature fixes without applying them', () => {
    const suggestions = suggestChartFixes(rows);
    expect(suggestions.find((item) => item.row === 5)?.changes).toEqual({ accountNature: 'CREDIT', contraAccount: 'Yes' });
    expect(suggestions.find((item) => item.row === 6)?.changes).toEqual({ accountNature: 'CREDIT' });
    expect(rows[4].accountNature).toBe('DEBIT');
    expect(suggestions.some((item) => item.row === 7)).toBe(false);
  });

  it('drops a nature hint when AI suggests a type for the row', () => {
    const suggestions = suggestChartFixes(rows, { types: [{ row: 6, accountType: 'ASSET' }] });
    expect(suggestions.filter((item) => item.row === 6).map((item) => item.changes)).toEqual([{ accountType: 'ASSET', accountNature: 'DEBIT' }]);
  });

  it('keeps only valid AI titles and types', () => {
    const suggestions = suggestChartFixes(rows, {
      titles: [
        { row: 4, accountTitle: 'Transportation and Travel' },
        { row: 99, accountTitle: 'x' },
      ],
      types: [
        { row: 4, accountType: 'REVENUE' },
        { row: 4, accountType: 'NOPE' },
      ],
    });
    expect(suggestions.filter((item) => item.row === 4).map((item) => item.changes)).toEqual([
      { parentAccountCode: '5900000' },
      { accountTitle: 'Transportation and Travel' },
      { accountType: 'REVENUE', accountNature: 'CREDIT' },
    ]);
  });

  it('moves a retyped row, and a row of another type than its parent, under a group of its own type', () => {
    const mixed = [
      row(1, '4000000', 'Revenues', { accountLevel: 'MAJOR', accountType: 'REVENUE', accountNature: 'CREDIT', isPostingAccount: 'No' }),
      row(2, '4900000', 'Revenues - General', {
        accountLevel: 'SUB1',
        accountType: 'REVENUE',
        accountNature: 'CREDIT',
        isPostingAccount: 'No',
        parentAccountCode: '4000000',
      }),
      row(3, '5500000', 'Other Income and Expense', { accountLevel: 'MAJOR', isPostingAccount: 'No' }),
      row(4, '5590000', 'Other Income and Expense - General', { accountLevel: 'SUB1', isPostingAccount: 'No', parentAccountCode: '5500000' }),
      row(5, '5500200', 'Other Income', { parentAccountCode: '5590000' }),
      row(6, '4101000', 'Cost of Services', { parentAccountCode: '4900000' }),
    ];
    const suggestions = suggestChartFixes(mixed, { types: [{ row: 5, accountType: 'REVENUE' }] });
    expect(suggestions.find((item) => item.row === 5)?.changes).toEqual({ accountType: 'REVENUE', accountNature: 'CREDIT', parentAccountCode: '4900000' });
    expect(suggestions.find((item) => item.row === 6)?.changes).toEqual({ parentAccountCode: '5590000' });
  });

  it('retypes a "Cost of" group typed REVENUE without AI, with every account under it', () => {
    const revenue = { accountType: 'REVENUE', accountNature: 'CREDIT' };
    const chart = [
      row(1, '40000000', 'Revenues', { ...revenue, accountLevel: 'MAJOR', isPostingAccount: 'No' }),
      row(2, '41000000', 'Cost of Sales', { ...revenue, accountNature: 'DEBIT', accountLevel: 'SUB1', isPostingAccount: 'No', parentAccountCode: '40000000' }),
      row(3, '41000200', 'Applied Direct Labor', { ...revenue, parentAccountCode: '41000000' }),
      row(4, '50000000', 'Expenses', { accountLevel: 'MAJOR', isPostingAccount: 'No' }),
    ];
    const suggestions = suggestChartFixes(chart);
    expect(suggestions.filter((item) => item.row === 2).map((item) => item.changes)).toEqual([
      { accountType: 'EXPENSE', accountNature: 'DEBIT', parentAccountCode: '50000000' },
    ]);
    expect(suggestions.find((item) => item.row === 3)?.changes).toEqual({ accountType: 'EXPENSE', accountNature: 'DEBIT' });
  });

  it('retypes a group caught in a parent loop without recursing forever', () => {
    const revenue = { accountType: 'REVENUE', accountNature: 'CREDIT', accountLevel: 'SUB1', isPostingAccount: 'No' };
    const looped = [
      row(1, '4100', 'Cost of Services', { ...revenue, parentAccountCode: '4100' }),
      row(2, '4200', 'Cost of Goods', { ...revenue, parentAccountCode: '4300' }),
      row(3, '4300', 'Direct Costs', { ...revenue, parentAccountCode: '4200' }),
    ];
    const suggestions = suggestChartFixes(looped);
    expect(suggestions.find((item) => item.row === 1)?.changes).toMatchObject({ accountType: 'EXPENSE' });
    expect(suggestions.find((item) => item.row === 3)?.changes).toMatchObject({ accountType: 'EXPENSE' });
  });

  it('flags a contra account that has its type normal nature', () => {
    const contra = [row(1, '1290', 'Accumulated Depreciation', { accountType: 'ASSET', accountNature: 'DEBIT', contraAccount: 'Yes' })];
    const natureFixes = () => suggestChartFixes(contra).filter((item) => 'accountNature' in item.changes);
    expect(natureFixes().map((item) => item.changes)).toEqual([{ accountNature: 'CREDIT' }]);
    contra[0].accountNature = 'CREDIT';
    expect(natureFixes()).toEqual([]);
  });
});

describe('suggestChartMapping and file levels', () => {
  const sheet = [
    { rowNumber: 2, cells: { Code: '5000000', Title: 'Cost of Sales', Group: 'Account Type', Report: 'Income Statement', Class: 'Grouping' } },
    { rowNumber: 3, cells: { Code: '5001000', Title: 'Salaries', Group: 'Sub Account', Report: 'Income Statement', Class: 'Posting' } },
    { rowNumber: 4, cells: { Code: '5500000', Title: 'Other Income and Expense', Group: 'Account Type', Report: 'Income Statement', Class: 'Grouping' } },
    { rowNumber: 5, cells: { Code: '5500200', Title: 'Other Income', Group: 'Sub Account', Report: 'Balance Sheet', Class: 'Posting' } },
  ];
  const mapping = {
    columns: { accountCode: 'Code', accountTitle: 'Title', isPostingAccount: 'Class' },
    values: { isPostingAccount: { Posting: 'Yes', Grouping: 'No' } },
  };

  it('suggests unused level and statement columns', () => {
    const suggestions = suggestChartMapping(sheet, mapping);
    expect(suggestions.map((item) => [item.field, item.header])).toEqual([
      ['accountLevel', 'Group'],
      ['statementSection', 'Report'],
    ]);
    expect(suggestions[0].values).toEqual({ 'Account Type': 'MAJOR', 'Sub Account': 'SPECIFIC' });
  });

  it('keeps rows the file marks as Major at the top level', () => {
    const withLevel = {
      columns: { ...mapping.columns, accountLevel: 'Group' },
      values: { ...mapping.values, accountLevel: { 'Account Type': 'MAJOR', 'Sub Account': 'SPECIFIC' } },
    };
    expect(transformChartWorkbookRows(sheet, mapping).find((item) => item.accountCode === '5500000')?.parentAccountCode).toBe('5000000');
    const rows = transformChartWorkbookRows(sheet, withLevel);
    expect(rows.find((item) => item.accountCode === '5500000')).toMatchObject({ parentAccountCode: '', accountLevel: 'MAJOR' });
    expect(rows.find((item) => item.accountCode === '5500200')?.parentAccountCode).toBe('5500000');
  });
});
