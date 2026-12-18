import { suggestPurchaseRequestImportHeaders } from './purchase-request-import-analysis.service';

describe('purchase request import header mapping', () => {
  it('maps known headers without confusing unit cost and total amount', () => {
    expect(suggestPurchaseRequestImportHeaders(['SKU', 'Qty', 'Unit Cost', 'Total Amount'])).toEqual(['itemCode', 'quantity', 'cost', null]);
  });
});
