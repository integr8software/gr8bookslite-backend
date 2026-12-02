import { getRequestForPaymentLineConsumption, getRequestForPaymentVouchers } from './request-for-payment-balance.util';

describe('getRequestForPaymentVouchers', () => {
  it('lists each voucher once with its copied amount and flags a posted DV whose check is not released', async () => {
    const dv = {
      id: 7n,
      transactionNo: 'DV000007',
      status: 'POSTED',
      createdAt: new Date('2026-11-02'),
      amount: 300,
      documentDate: new Date('2026-11-02'),
      creditAccountId: null,
      partyNameSnapshot: 'Payee',
      paymentDetails: { checkNo: '1001' },
      details: [],
      checkReleases: [],
    };
    const cv = { id: 3n, transactionNo: 'CV000003', status: 'DRAFT', documentDate: new Date('2026-11-01'), createdAt: new Date('2026-11-01') };
    const client = {
      cashVoucherDetail: { findMany: jest.fn().mockResolvedValue([{ netPayableAmount: 50, voucher: cv }]) },
      disbursementVoucherDetail: {
        findMany: jest.fn().mockResolvedValue([
          { netPayableAmount: 100, voucher: dv },
          { netPayableAmount: 200, voucher: dv },
        ]),
      },
      pettyCashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const vouchers = await getRequestForPaymentVouchers(client as never, 1, 9n);

    expect(vouchers).toEqual([
      { type: 'CV', id: '3', transactionNo: 'CV000003', status: 'DRAFT', documentDate: '2026-11-01', amount: 50, awaitingCheckRelease: false },
      { type: 'DV', id: '7', transactionNo: 'DV000007', status: 'POSTED', documentDate: '2026-11-02', amount: 300, awaitingCheckRelease: true },
    ]);
  });
});

describe('getRequestForPaymentLineConsumption', () => {
  const postedDv = (checkReleases: Array<Record<string, unknown>>) => ({
    status: 'POSTED',
    amount: 500,
    documentDate: new Date('2026-11-02'),
    creditAccountId: null,
    partyNameSnapshot: 'Payee',
    paymentDetails: { checkNo: '1001' },
    details: [],
    checkReleases,
  });
  const consumptionFor = (voucher: ReturnType<typeof postedDv>) =>
    getRequestForPaymentLineConsumption(
      {
        cashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
        disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([{ requestForPaymentDetailId: 11n, netPayableAmount: 500, voucher }]) },
        pettyCashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
      } as never,
      1,
      [9n],
    );

  it('reserves but does not pay with a posted DV whose check is not released', async () => {
    expect((await consumptionFor(postedDv([]))).get('11')).toEqual({ reserved: 500, paid: 0 });
  });

  it('pays with a posted DV once its check is released', async () => {
    const released = [{ checkNo: '1001', status: 'RELEASED', releasedAt: new Date('2026-11-03') }];
    expect((await consumptionFor(postedDv(released))).get('11')).toEqual({ reserved: 500, paid: 500 });
  });
});
