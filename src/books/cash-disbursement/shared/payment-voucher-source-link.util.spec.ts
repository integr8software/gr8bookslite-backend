import type { Prisma } from '#gr8neo/prisma/books';
import { EmptyPaymentVoucherSourceLinks, resolvePaymentVoucherSourceLinks } from './payment-voucher-source-link.util';

function createTx(
  rows: Partial<Record<'accountsPayableVoucher' | 'advancesToSupplier' | 'cashAdvance' | 'pettyCashReplenishment' | 'revolvingFundReplenishment', unknown[]>>,
) {
  const delegate = (key: keyof typeof rows) => ({ findMany: jest.fn().mockResolvedValue(rows[key] ?? []) });
  return {
    accountsPayableVoucher: delegate('accountsPayableVoucher'),
    advancesToSupplier: delegate('advancesToSupplier'),
    cashAdvance: delegate('cashAdvance'),
    pettyCashReplenishment: delegate('pettyCashReplenishment'),
    revolvingFundReplenishment: delegate('revolvingFundReplenishment'),
  } as unknown as Prisma.TransactionClient & Record<string, { findMany: jest.Mock }>;
}

describe('resolvePaymentVoucherSourceLinks', () => {
  it('links an APV copy to the single matching voucher id', async () => {
    const tx = createTx({ accountsPayableVoucher: [{ apvId: 41n }] });

    const links = await resolvePaymentVoucherSourceLinks(tx, 7, {
      referenceModule: 'Accounts Payable Voucher',
      referenceNos: ['APV-0001', ' APV-0001 '],
    });

    expect(links).toEqual({ ...EmptyPaymentVoucherSourceLinks, accountsPayableVoucherId: 41n });
    expect(tx.accountsPayableVoucher.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: 7, transactionNo: { in: ['APV-0001'], mode: 'insensitive' } }) }),
    );
  });

  it('links a Cash Advance reimbursement copy to the cash advance', async () => {
    const tx = createTx({ cashAdvance: [{ id: 9n }] });

    const links = await resolvePaymentVoucherSourceLinks(tx, 7, { referenceModule: 'Cash Advance Reimbursement', referenceNos: ['CA-9'] });

    expect(links.cashAdvanceId).toBe(9n);
  });

  it('leaves the link empty when the number matches more than one document', async () => {
    const tx = createTx({ pettyCashReplenishment: [{ id: 1n }, { id: 2n }] });

    const links = await resolvePaymentVoucherSourceLinks(tx, 7, { referenceModule: 'Petty Cash Replenishment', referenceNos: ['PCR-1'] });

    expect(links).toEqual(EmptyPaymentVoucherSourceLinks);
  });

  it('does not query anything without a Copy From module or number', async () => {
    const tx = createTx({});

    await expect(resolvePaymentVoucherSourceLinks(tx, 7, { referenceModule: null, referenceNos: ['APV-1'] })).resolves.toEqual(EmptyPaymentVoucherSourceLinks);
    await expect(resolvePaymentVoucherSourceLinks(tx, 7, { referenceModule: 'Accounts Payable Voucher', referenceNos: [''] })).resolves.toEqual(
      EmptyPaymentVoucherSourceLinks,
    );
    expect(tx.accountsPayableVoucher.findMany).not.toHaveBeenCalled();
  });
});
