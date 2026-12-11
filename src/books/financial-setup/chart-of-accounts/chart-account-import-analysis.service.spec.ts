import { suggestChartAccountImportMapping } from './chart-account-import-analysis.service';

describe('suggestChartAccountImportMapping', () => {
  it('recognizes required, hierarchy, and bank headers without duplicating fields', () => {
    expect(
      suggestChartAccountImportMapping([
        'Account Title',
        'Account Code',
        'Parent Account Code',
        'Account Level',
        'Account Type',
        'Account Nature',
        'Statement Section',
        'Bank Name',
        'Bank Name',
      ]),
    ).toEqual(['accountName', 'sourceAccountCode', 'parentAccount', 'accountLevel', 'accountType', 'normalBalance', 'statementSection', 'bankName', null]);
  });
});
