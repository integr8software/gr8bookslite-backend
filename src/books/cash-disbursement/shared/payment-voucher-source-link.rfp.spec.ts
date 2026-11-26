import { resolvePaymentVoucherSourceLinks } from './payment-voucher-source-link.util';

describe('resolvePaymentVoucherSourceLinks: Request for Payment', () => {
  it('links requestForPaymentId when exactly one request matches the reference number', async () => {
    const tx = { requestForPayment: { findMany: jest.fn().mockResolvedValue([{ id: 12n }]) } };
    await expect(resolvePaymentVoucherSourceLinks(tx as never, 7, { referenceModule: 'Request for Payment', referenceNos: ['RFP-0012'] })).resolves.toEqual(
      expect.objectContaining({ requestForPaymentId: 12n, accountsPayableVoucherId: null }),
    );
  });

  it('leaves the link empty when the number is ambiguous', async () => {
    const tx = { requestForPayment: { findMany: jest.fn().mockResolvedValue([{ id: 12n }, { id: 13n }]) } };
    await expect(resolvePaymentVoucherSourceLinks(tx as never, 7, { referenceModule: 'Request for Payment', referenceNos: ['RFP-0012'] })).resolves.toEqual(
      expect.objectContaining({ requestForPaymentId: null }),
    );
  });
});
