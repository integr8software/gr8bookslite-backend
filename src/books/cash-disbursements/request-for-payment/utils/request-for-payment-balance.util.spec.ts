import { getRequestForPaymentLineConsumption, getRequestForPaymentVouchers } from './request-for-payment-balance.util';

describe('getRequestForPaymentVouchers', () => {
  it('lists each voucher once with its copied amount and flags a posted CV whose cash or a posted DV whose check is not released', async () => {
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
    const postedCv = {
      id: 4n,
      transactionNo: 'CV000004',
      status: 'POSTED',
      documentDate: new Date('2026-11-01'),
      createdAt: new Date('2026-11-01T01:00:00Z'),
      releasedAt: null,
    };
    const client = {
      cashVoucherDetail: {
        findMany: jest.fn().mockResolvedValue([
          { netPayableAmount: 50, voucher: cv },
          { netPayableAmount: 70, voucher: postedCv },
        ]),
      },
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
      { type: 'CV', id: '4', transactionNo: 'CV000004', status: 'POSTED', documentDate: '2026-11-01', amount: 70, awaitingCheckRelease: true },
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

  it('pays with a posted CV only once its cash is released (decision 2026-12-02)', async () => {
    const cashConsumption = (releasedAt: Date | null) =>
      getRequestForPaymentLineConsumption(
        {
          cashVoucherDetail: {
            findMany: jest.fn().mockResolvedValue([{ requestForPaymentDetailId: 12n, netPayableAmount: 300, voucher: { status: 'POSTED', releasedAt } }]),
          },
          disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
          pettyCashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) },
        } as never,
        1,
        [9n],
      );
    expect((await cashConsumption(null)).get('12')).toEqual({ reserved: 300, paid: 0 });
    expect((await cashConsumption(new Date('2026-11-03'))).get('12')).toEqual({ reserved: 300, paid: 300 });
  });

  it('pays with a posted DV once its check is released', async () => {
    const released = [{ checkNo: '1001', status: 'RELEASED', releasedAt: new Date('2026-11-03') }];
    expect((await consumptionFor(postedDv(released))).get('11')).toEqual({ reserved: 500, paid: 500 });
  });
});

describe('getRequestForPaymentLineConsumption by Payment Schedule row', () => {
  it('totals Disbursement Voucher lines per row and leaves lines without a row unlinked', async () => {
    const line = (requestForPaymentScheduleId: string | null, netPayableAmount: number) => ({
      requestForPaymentDetailId: 1n,
      requestForPaymentScheduleId,
      netPayableAmount,
      voucher: { status: 'DRAFT' },
    });
    const none = { findMany: jest.fn().mockResolvedValue([]) };
    const client = {
      cashVoucherDetail: none,
      pettyCashVoucherDetail: none,
      disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([line('a', 100), line('a', 50), line('b', 30), line(null, 20)]) },
    };

    const result = await getRequestForPaymentLineConsumption(client as never, 1, [9n]);

    expect(result.get('1')).toEqual({
      reserved: 200,
      paid: 0,
      schedules: new Map([
        ['a', 150],
        ['b', 30],
      ]),
    });
  });
});
