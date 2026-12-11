import { resolveFundReceiptLink } from './fund-receipt-link';

describe('resolveFundReceiptLink', () => {
  it('preserves omitted links on update and clears explicit null links', () => {
    const current = { fundId: 1n, fundReturnPurpose: 'DECREASE' as const, pcfRfCountSheetId: null };
    expect(resolveFundReceiptLink({}, current)).toEqual(current);
    expect(resolveFundReceiptLink({ fundId: null }, current)).toEqual({ fundId: null, fundReturnPurpose: null, pcfRfCountSheetId: null });
  });

  it.each([
    { fundId: '1', pcfRfCountSheetId: '2' },
    { fundId: '1', serviceInvoiceId: '3' },
    { pcfRfCountSheetId: '2', cashAdvanceRefundNo: 'CA-1' },
    { fundId: '1', details: [{ billingInvoiceId: '4' }] },
    { pcfRfCountSheetId: '2', details: [{ salesInvoiceId: '5' }] },
  ])('rejects mixed sources %j', (input) => {
    expect(() => resolveFundReceiptLink(input)).toThrow();
  });
});
