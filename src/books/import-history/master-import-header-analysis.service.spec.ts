import { suggestMasterImportHeaders } from './master-import-header-analysis.service';

describe('Master import header suggestions', () => {
  it('matches destination labels once and leaves unknown columns for review', () => {
    expect(suggestMasterImportHeaders(['Service Name', 'Revenue-Account ID', 'Unknown', 'Service Name'], ['Service Name', 'Revenue Account ID'])).toEqual([
      'Service Name',
      'Revenue Account ID',
      null,
      null,
    ]);
  });
});
