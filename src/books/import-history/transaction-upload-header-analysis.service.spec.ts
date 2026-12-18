import { suggestTransactionUploadHeaders } from './transaction-upload-header-analysis.service';

describe('Transaction upload header suggestions', () => {
  it('maps only exact allowed fields and leaves unknown headers for review', () => {
    expect(suggestTransactionUploadHeaders(['Document Date', 'Vendor', 'Amount', 'Amount'], ['documentDate', 'partyName', 'amount'])).toEqual([
      'documentDate',
      null,
      'amount',
      null,
    ]);
  });
});
