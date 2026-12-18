import { mapWorkbookByHeaders, sanitizeWorkbookMapping, type WorkbookSheetSample } from './workbook-mapping.util';

const samples: WorkbookSheetSample[] = [
  {
    name: 'COA',
    headers: ['AccountCode', 'AccountTitle', 'ReportAlias', 'Class', 'Type'],
    sampleRows: [],
    distinctValues: { Class: ['Grouping', 'Posting'], Type: ['ASSETS', 'EXPENSES'] },
  },
  { name: 'Bank', headers: ['Bank', 'AccountCode', 'Type'], sampleRows: [], distinctValues: { Type: ['Current'] } },
  { name: 'Notes', headers: ['Remarks'], sampleRows: [], distinctValues: {} },
];

describe('sanitizeWorkbookMapping', () => {
  it('drops unknown kinds, fields, headers and values', () => {
    const [chart, bank, notes] = sanitizeWorkbookMapping(
      {
        sheets: [
          {
            name: 'COA',
            kind: 'CHART_OF_ACCOUNTS',
            columns: {
              accountCode: 'AccountCode',
              accountTitle: 'AccountTitle',
              isPostingAccount: 'Class',
              accountType: 'Type',
              madeUp: 'Type',
              accountNature: 'Missing',
            },
            values: { isPostingAccount: { Grouping: 'No', Posting: 'Yes', Other: 'Yes' }, accountType: { ASSETS: 'ASSET', EXPENSES: 'COST' } },
          },
          {
            name: 'Bank',
            kind: 'BANK_ACCOUNTS',
            columns: { bankName: 'Bank', accountCode: 'AccountCode', accountType: 'Type' },
            values: { accountType: { Current: 'CURRENT' } },
          },
          { name: 'Notes', kind: 'PAYROLL', columns: {} },
        ],
      },
      samples,
    );

    expect(chart).toEqual({
      name: 'COA',
      kind: 'CHART_OF_ACCOUNTS',
      columns: { accountCode: 'AccountCode', accountTitle: 'AccountTitle', isPostingAccount: 'Class', accountType: 'Type' },
      values: { isPostingAccount: { Grouping: 'No', Posting: 'Yes' }, accountType: { ASSETS: 'ASSET' } },
    });
    expect(bank).toMatchObject({ kind: 'BANK_ACCOUNTS', values: { accountType: { Current: 'CURRENT' } } });
    expect(notes.kind).toBe('UNUSED');
  });

  it('marks a sheet unused when its required columns are missing', () => {
    const [chart] = sanitizeWorkbookMapping({ sheets: [{ name: 'COA', kind: 'CHART_OF_ACCOUNTS', columns: { accountCode: 'AccountCode' } }] }, samples);

    expect(chart).toEqual({ name: 'COA', kind: 'UNUSED', columns: {}, values: {} });
  });
});

describe('mapWorkbookByHeaders', () => {
  it('finds the template chart and other sheets by header names', () => {
    const [chart, bank, notes] = mapWorkbookByHeaders(samples);

    expect(chart).toMatchObject({
      kind: 'CHART_OF_ACCOUNTS',
      columns: { accountCode: 'AccountCode', accountTitle: 'AccountTitle', reportAlias: 'ReportAlias' },
    });
    expect(bank).toMatchObject({ kind: 'BANK_ACCOUNTS', columns: { bankName: 'Bank', accountCode: 'AccountCode', accountType: 'Type' } });
    expect(notes.kind).toBe('UNUSED');
  });

  it('reads an "AccountType" column of statement names as Statement Section and takes the type from "Type"', () => {
    const [chart] = mapWorkbookByHeaders([
      {
        name: 'COA',
        headers: ['AccountCode', 'AccountType', 'AccountTitle', 'Type'],
        sampleRows: [],
        distinctValues: { AccountType: ['Balance Sheet', 'Income Statement'], Type: ['ASSETS', 'Expenses'] },
      },
    ]);

    expect(chart.columns).toMatchObject({ statementSection: 'AccountType', accountType: 'Type' });
  });
});
