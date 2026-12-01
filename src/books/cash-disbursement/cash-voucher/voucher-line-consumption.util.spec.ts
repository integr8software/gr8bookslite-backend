import { getVoucherLineConsumption, groupCopiedLinesBySource, toStoredSourceLines } from './voucher-line-consumption.util';

describe('voucher line consumption (PCR / RFR / ATS sources)', () => {
  it.each(['pettyCashReplenishmentId', 'revolvingFundReplenishmentId', 'advancesToSupplierId'] as const)(
    'groups copied %s lines by the typed source id and skips unlinked rows',
    (key) => {
      const allocations = groupCopiedLinesBySource(
        [
          { [key]: '7', grossAmount: 4000, netPayableAmount: 3800 },
          { [key]: '7', grossAmount: 2000, netPayableAmount: 1900 },
          { grossAmount: 5700, netPayableAmount: 5700 },
        ],
        key,
      );
      expect(allocations).toEqual([{ sourceId: 7n, grossAmount: 6000, netPayableAmount: 5700 }]);
    },
  );

  it('ignores lines linked to a different source type', () => {
    expect(groupCopiedLinesBySource([{ cashAdvanceId: '7', grossAmount: 100 }], 'pettyCashReplenishmentId')).toEqual([]);
  });

  it('sums other active CV/DV lines by the line FK and excludes the voucher being saved', async () => {
    const tx = {
      cashVoucherDetail: { findMany: jest.fn().mockResolvedValue([{ pettyCashReplenishmentId: 7n, grossAmount: 100, netPayableAmount: 90, debit: 100 }]) },
      disbursementVoucherDetail: {
        findMany: jest.fn().mockResolvedValue([{ pettyCashReplenishmentId: 7n, grossAmount: 50, netPayableAmount: 50, debit: 50 }]),
      },
    };
    const consumed = await getVoucherLineConsumption(tx as never, 1, 'pettyCashReplenishmentId', [7n], 'cash-voucher', 55n);
    expect(consumed.gross.get('7')).toBe(150);
    expect(consumed.disburse.get('7')).toBe(140);
    expect(tx.cashVoucherDetail.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ pettyCashReplenishmentId: { in: [7n] }, voucher: expect.objectContaining({ id: { not: 55n } }) }),
      }),
    );
    expect(tx.disbursementVoucherDetail.findMany.mock.calls[0][0].where.voucher).not.toHaveProperty('id');
  });

  it('keeps counting Closed CV/DV lines, so a paid replenishment cannot be paid again', async () => {
    const tx = { cashVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) }, disbursementVoucherDetail: { findMany: jest.fn().mockResolvedValue([]) } };
    await getVoucherLineConsumption(tx as never, 1, 'pettyCashReplenishmentId', [7n]);
    expect(tx.cashVoucherDetail.findMany.mock.calls[0][0].where.voucher.status.in).toContain('CLOSED');
    expect(tx.disbursementVoucherDetail.findMany.mock.calls[0][0].where.voucher.status.in).toContain('CLOSED');
  });

  it('turns saved lines back into source lines for a status-change re-check', () => {
    const lines = toStoredSourceLines([
      { pettyCashReplenishmentId: 7n, revolvingFundReplenishmentId: null, grossAmount: 100, netPayableAmount: 90, debit: 100 },
    ]);
    expect(groupCopiedLinesBySource(lines, 'pettyCashReplenishmentId')).toEqual([{ sourceId: 7n, grossAmount: 100, netPayableAmount: 90 }]);
  });
});
