import { FundClassification } from '#gr8neo/prisma/books';
import { PcfRfCountSheetSourcesService } from './pcf-rf-count-sheet-sources.service';

const cutoff = new Date('2026-11-27T10:00:00+08:00');
const fund = { id: 1n, classification: FundClassification.PETTY_CASH };

const pcv = (id: bigint, amount: number, overrides: Record<string, unknown> = {}) => ({
  id,
  transactionNo: `PCV-${id}`,
  documentDate: new Date('2026-11-20'),
  partyNameSnapshot: 'Requestor',
  remarks: 'Supplies',
  amount,
  details: [{ partyNameSnapshot: 'Supplier', particulars: 'Supplies' }],
  ...overrides,
});

const dv = (checkNo: string, release?: Record<string, unknown>) => ({
  id: 9n,
  transactionNo: 'DV-9',
  amount: 4000,
  documentDate: new Date('2026-11-25'),
  creditAccountId: null,
  partyNameSnapshot: 'Custodian',
  paymentDetails: { checkNo, bankName: 'Bank' },
  details: [],
  checkReleases: release ? [{ checkNo, ...release }] : [],
});

function setup(options: { vouchers?: unknown[]; lines?: unknown[]; received?: Map<string, number>; dvs?: unknown[] }) {
  const tx = {
    pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([{ id: 40n }]) },
    disbursementVoucher: { findMany: jest.fn().mockResolvedValue(options.dvs ?? []) },
    pettyCashVoucher: { findMany: jest.fn().mockResolvedValue(options.vouchers ?? []) },
    pettyCashReplenishmentDetail: { findMany: jest.fn().mockResolvedValue(options.lines ?? []) },
    pcfRfCountSheetCheck: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const balance = { getBalance: jest.fn().mockResolvedValue({ authorizedAmount: 10000, receivedByReplenishment: options.received ?? new Map() }) };
  const service = new PcfRfCountSheetSourcesService({ persistence: tx } as never, balance as never);
  return { tx, balance, service };
}

describe('PcfRfCountSheetSourcesService.pullForFund', () => {
  it('includes only the settlement adjustments computed at this count cutoff', async () => {
    const { service, tx, balance } = setup({});
    balance.getBalance.mockResolvedValue({ authorizedAmount: 10000, receivedByReplenishment: new Map(), settlementAdjustmentAmount: -500 });
    expect(await service.pullForFund(7, fund, cutoff, tx as never)).toMatchObject({ authorizedAmount: 10000, settlementAdjustmentAmount: -500 });
    expect(balance.getBalance).toHaveBeenCalledWith(7, 1n, { asOf: cutoff, client: tx });
  });
  it('lists the fund’s released, unreplenished vouchers and reads balances as of the cutoff', async () => {
    const { service, tx, balance } = setup({ vouchers: [pcv(1n, 1500), pcv(2n, 2500)] });
    const result = await service.pullForFund(7, fund, cutoff, tx as never);
    expect(balance.getBalance).toHaveBeenCalledWith(7, 1n, { asOf: cutoff, client: tx });
    expect(tx.pettyCashVoucher.findMany.mock.calls[0][0].where).toMatchObject({ companyId: 7, fundId: 1n, releasedAt: { lte: cutoff } });
    expect(result).toMatchObject({ authorizedAmount: 10000, outstandingVoucherTotal: 4000 });
  });

  it('counts an opening voucher only from its fund opening cutoff, and a count right after approval balances (decision 2026-12-01)', async () => {
    // ₱10,000 opening = ₱8,000 cash + ₱2,000 historical voucher; the count finds ₱8,000 in bills and coins.
    const { service, tx } = setup({ vouchers: [pcv(5n, 2000, { openingSource: 'EXTERNAL' })] });
    const result = await service.pullForFund(7, fund, cutoff, tx as never);
    expect(tx.pettyCashVoucher.findMany.mock.calls[0][0].where.AND).toEqual(
      expect.arrayContaining([{ OR: [{ openingSource: null }, { fundOpening: { openingCutoffAt: { lte: cutoff } } }] }]),
    );
    expect(result.outstandingVoucherTotal).toBe(2000);
    expect(8000 + result.outstandingVoucherTotal - result.authorizedAmount).toBe(0);
  });

  it('reduces only the part of a voucher a partly received replenishment covers (requirement §20.3)', async () => {
    const { service, tx } = setup({
      vouchers: [pcv(1n, 4000)],
      lines: [{ replenishmentId: 40n, lineNumber: 1, netPayableAmount: 4000, pettyCashVoucherId: 1n }],
      received: new Map([['40', 2000]]),
    });
    const result = await service.pullForFund(7, fund, cutoff, tx as never);
    expect(result.vouchers).toEqual([expect.objectContaining({ id: '1', amount: 2000 })]);
    expect(result.outstandingVoucherTotal).toBe(2000);
  });

  it('shows an unreleased replenishment check separately without adding it (requirement §20.1)', async () => {
    const { service, tx } = setup({ vouchers: [pcv(1n, 4000)], dvs: [dv('000123')] });
    const result = await service.pullForFund(7, fund, cutoff, tx as never);
    expect(result.checks).toEqual([expect.objectContaining({ key: '9:000123', status: 'UNRELEASED', amount: 4000 })]);
    expect(result).toMatchObject({ unreleasedCheckTotal: 4000, outstandingVoucherTotal: 4000 });
  });

  it('only reads checks of DVs that fund the fund or pay its replenishments', async () => {
    const { service, tx } = setup({});
    await service.pullForFund(7, fund, cutoff, tx as never);
    expect(tx.disbursementVoucher.findMany.mock.calls[0][0].where).toMatchObject({
      postedAt: { lte: cutoff },
      OR: [{ fundId: 1n }, { details: { some: { pettyCashReplenishmentId: { in: [40n] } } } }],
    });
  });

  it.each([
    ['released before the cutoff is a candidate for on hand', { status: 'RELEASED', releasedAt: new Date('2026-11-27T09:00:00+08:00') }, 'RELEASED'],
    ['released after the cutoff is still unreleased at the count', { status: 'RELEASED', releasedAt: new Date('2026-11-27T14:00:00+08:00') }, 'UNRELEASED'],
  ])('treats a check %s', async (_label, release, status) => {
    const { service, tx } = setup({ dvs: [dv('000123', release)] });
    const result = await service.pullForFund(7, fund, cutoff, tx as never);
    expect(result.checks[0]?.status).toBe(status);
  });

  it('leaves out a check cleared before the cutoff (it is cash now)', async () => {
    const { service, tx } = setup({
      dvs: [dv('000123', { status: 'CLEARED', releasedAt: new Date('2026-11-26T09:00:00+08:00'), clearedAt: new Date('2026-11-26T15:00:00+08:00') })],
    });
    expect((await service.pullForFund(7, fund, cutoff, tx as never)).checks).toEqual([]);
  });
});
