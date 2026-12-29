import { suggestChartAccountImportMapping } from './chart-account-import-analysis.service';

describe('suggestChartAccountImportMapping', () => {
  it('recognizes exact, shortened, and misspelled account headers without duplicating fields', () => {
    expect(
      suggestChartAccountImportMapping([
        'Account Titl',
        'Acct Code',
        'Parent Account Code',
        'AccountGroup',
        'Type',
        'Account Nature',
        'Statement Section',
        'Class',
        'Class',
      ]),
    ).toEqual([
      'accountTitle',
      'sourceAccountCode',
      'parentAccount',
      'accountLevel',
      'accountType',
      'normalBalance',
      'statementSection',
      'isPostingAccount',
      null,
    ]);
  });
});
