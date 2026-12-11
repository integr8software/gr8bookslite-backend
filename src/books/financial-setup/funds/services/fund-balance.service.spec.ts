import { getFundSpendAt, listFundMovements, summarizeFundBalance } from './fund-balance.service';

const at = (iso: string) => new Date(iso);

describe('summarizeFundBalance', () => {
  // Requirement §17.1: 10,000 fund, three released PCVs (4,000), replenished by a received DV.
  const funding = [{ amount: 10000, receivedAt: at('2026-11-01T01:00:00Z') }];
  const spend = [
    { amount: 1500, releasedAt: at('2026-11-02T01:00:00Z'), isApproved: false },
    { amount: 2000, releasedAt: at('2026-11-03T01:00:00Z'), isApproved: false },
    { amount: 500, releasedAt: at('2026-11-04T01:00:00Z'), isApproved: false },
  ];
  const replenishments = [{ id: '7', amount: 4000, isOpen: true }];

  it('reduces cash only for released vouchers and keeps it reduced while replenishment is unreceived', () => {
    const result = summarizeFundBalance({
      funding,
      spend: [...spend, { amount: 1000, releasedAt: null, isApproved: true }],
      replenishmentReceipts: [{ amount: 4000, receivedAt: null, sourceId: '7' }],
      replenishments,
      asOf: at('2026-11-10T00:00:00Z'),
    });
    expect(result).toMatchObject({
      authorizedAmount: 10000,
      expectedCashAmount: 6000,
      reservedAmount: 1000,
      availableAmount: 5000,
      outstandingPaidAmount: 4000,
      pendingReplenishmentAmount: 4000,
    });
  });

  it('restores cash once the replenishment is received, and a cutoff before receipt still shows the old balance', () => {
    const input = {
      funding,
      spend,
      replenishmentReceipts: [{ amount: 4000, receivedAt: at('2026-11-27T06:00:00Z'), sourceId: '7' }],
      replenishments: [{ id: '7', amount: 4000, isOpen: false }],
    };
    expect(summarizeFundBalance({ ...input, asOf: at('2026-11-27T07:00:00Z') })).toMatchObject({ expectedCashAmount: 10000, outstandingPaidAmount: 0 });
    expect(summarizeFundBalance({ ...input, asOf: at('2026-11-27T02:00:00Z') })).toMatchObject({ expectedCashAmount: 6000, outstandingPaidAmount: 4000 });
  });

  it('does not count funding until it is received', () => {
    const result = summarizeFundBalance({
      funding: [{ amount: 10000, receivedAt: null }],
      spend: [],
      replenishmentReceipts: [],
      replenishments: [],
      asOf: at('2026-11-10T00:00:00Z'),
    });
    expect(result).toMatchObject({ authorizedAmount: 0, pendingFundingAmount: 10000, expectedCashAmount: 0 });
  });

  // Round 2 (decision 2026-11-28): returns lower the allocation and the cash; settlements move cash only.
  it('lowers the allocation and the cash by a posted return, and keeps an unposted return pending', () => {
    const input = { funding, spend: [], replenishmentReceipts: [], replenishments: [], asOf: at('2026-11-10T00:00:00Z') };
    expect(summarizeFundBalance({ ...input, returns: [{ amount: 2000, receivedAt: at('2026-11-05T01:00:00Z') }] })).toMatchObject({
      authorizedAmount: 8000,
      expectedCashAmount: 8000,
      pendingReturnAmount: 0,
    });
    expect(summarizeFundBalance({ ...input, returns: [{ amount: 2000, receivedAt: null }] })).toMatchObject({
      authorizedAmount: 10000,
      expectedCashAmount: 10000,
      pendingReturnAmount: 2000,
    });
  });

  it('applies a settlement write-off and a later restoration to the cash but never to the allocation', () => {
    const base = { funding, spend, replenishmentReceipts: [], replenishments, asOf: at('2026-11-20T00:00:00Z') };
    // Shortage 500 written off (credit fund account), then restored by the custodian (debit fund account).
    const writtenOff = summarizeFundBalance({ ...base, adjustments: [{ amount: -500, receivedAt: at('2026-11-15T01:00:00Z') }] });
    expect(writtenOff).toMatchObject({ authorizedAmount: 10000, expectedCashAmount: 5500, outstandingPaidAmount: 4000 });
    const restored = summarizeFundBalance({
      ...base,
      adjustments: [
        { amount: -500, receivedAt: at('2026-11-15T01:00:00Z') },
        { amount: 500, receivedAt: at('2026-11-16T01:00:00Z') },
      ],
    });
    expect(restored).toMatchObject({ authorizedAmount: 10000, expectedCashAmount: 6000 });
  });

  it('keeps a recognized overage out of available cash until it is returned (excess is not spendable)', () => {
    const base = { funding, spend, replenishmentReceipts: [], replenishments, asOf: at('2026-11-20T00:00:00Z') };
    const recognized = { amount: 500, receivedAt: at('2026-11-15T01:00:00Z') };
    expect(summarizeFundBalance({ ...base, adjustments: [recognized] })).toMatchObject({
      authorizedAmount: 10000,
      expectedCashAmount: 6500,
      availableAmount: 6000,
    });
    // Partial return of 200: 300 excess remains restricted.
    const partial = summarizeFundBalance({ ...base, adjustments: [recognized, { amount: -200, receivedAt: at('2026-11-16T01:00:00Z') }] });
    expect(partial).toMatchObject({ authorizedAmount: 10000, expectedCashAmount: 6300, availableAmount: 6000 });
    const returned = summarizeFundBalance({ ...base, adjustments: [recognized, { amount: -500, receivedAt: at('2026-11-16T01:00:00Z') }] });
    expect(returned).toMatchObject({ authorizedAmount: 10000, expectedCashAmount: 6000, availableAmount: 6000 });
  });

  it('keeps a released funding check out of available cash until it is encashed (cleared)', () => {
    const base = { funding, spend: [], replenishmentReceipts: [], replenishments: [] };
    const check = { amount: 10000, receivedAt: at('2026-11-01T01:00:00Z'), encashedAt: at('2026-11-03T01:00:00Z') };
    const held = summarizeFundBalance({ ...base, funding: [check], asOf: at('2026-11-02T00:00:00Z') });
    expect(held).toMatchObject({ authorizedAmount: 10000, expectedCashAmount: 10000, unencashedCheckAmount: 10000, availableAmount: 0 });
    const encashed = summarizeFundBalance({ ...base, funding: [check], asOf: at('2026-11-04T00:00:00Z') });
    expect(encashed).toMatchObject({ unencashedCheckAmount: 0, availableAmount: 10000 });
  });

  it('treats a check as cleared for the whole Manila day it cleared, even before the recorded clearing time', () => {
    const base = { funding, spend: [], replenishmentReceipts: [], replenishments: [] };
    // Cleared 04 Dec 2026 11:59 PM Manila; checked at 9:00 AM Manila the same day.
    const check = { amount: 10000, receivedAt: at('2026-12-04T01:00:00Z'), encashedAt: at('2026-12-04T15:59:00Z') };
    const sameDay = summarizeFundBalance({ ...base, funding: [check], asOf: at('2026-12-04T01:00:00Z') });
    expect(sameDay).toMatchObject({ unencashedCheckAmount: 0, availableAmount: 10000 });
    // Cleared 05 Dec 2026 12:30 AM Manila is the next Manila day, so the check is still held on the 4th.
    const nextDay = summarizeFundBalance({ ...base, funding: [{ ...check, encashedAt: at('2026-12-04T16:30:00Z') }], asOf: at('2026-12-04T15:00:00Z') });
    expect(nextDay).toMatchObject({ unencashedCheckAmount: 10000, availableAmount: 0 });
  });

  it('raises the allocation by a retention without counting the excess cash twice', () => {
    const base = { funding, spend: [], replenishmentReceipts: [], replenishments: [], asOf: at('2026-11-20T00:00:00Z') };
    const recognized = { amount: 500, receivedAt: at('2026-11-15T01:00:00Z') };
    const kept = summarizeFundBalance({ ...base, adjustments: [recognized], retentions: [{ amount: 300, receivedAt: at('2026-11-16T01:00:00Z') }] });
    expect(kept).toMatchObject({
      authorizedAmount: 10300,
      expectedCashAmount: 10500,
      settlementAdjustmentAmount: 200,
      excessCashAmount: 200,
      availableAmount: 10300,
    });
  });

  it('lists only movements that happened by the cutoff, oldest first', () => {
    const movements = listFundMovements({
      funding,
      spend: [...spend, { amount: 900, releasedAt: null, isApproved: true }],
      replenishmentReceipts: [{ amount: 4000, receivedAt: at('2026-11-27T06:00:00Z'), sourceId: '7' }],
      replenishments,
      returns: [{ amount: 1000, receivedAt: null }],
      asOf: at('2026-11-10T00:00:00Z'),
    });
    expect(movements.map((movement) => [movement.type, movement.cashIn, movement.cashOut])).toEqual([
      ['FUNDING', 10000, 0],
      ['SPEND', 0, 1500],
      ['SPEND', 0, 2000],
      ['SPEND', 0, 500],
    ]);
  });

  it.each([-500, 500])('ends the allocation after closure with a %s settlement, preserving the historical cutoff', (adjustment) => {
    const closedAt = at('2026-11-20T00:00:00Z');
    const input = {
      funding,
      spend: [],
      replenishments: [],
      replenishmentReceipts: [],
      closedAt,
      adjustments: [{ amount: adjustment, receivedAt: at('2026-11-15T00:00:00Z') }],
      returns: [{ amount: 10000 + adjustment, receivedAt: at('2026-11-19T00:00:00Z') }],
    };
    expect(summarizeFundBalance({ ...input, asOf: closedAt })).toMatchObject({ authorizedAmount: 0, expectedCashAmount: 0 });
    expect(summarizeFundBalance({ ...input, asOf: at('2026-11-18T00:00:00Z') })).toMatchObject({
      authorizedAmount: 10000,
      expectedCashAmount: 10000 + adjustment,
    });
    expect(listFundMovements({ ...input, asOf: closedAt }).reduce((sum, row) => sum + row.cashIn - row.cashOut, 0)).toBe(0);
  });
});

describe('Existing Fund opening balance (decision 2026-12-01)', () => {
  const cutoff = at('2026-12-01T00:00:00Z');
  // ₱10,000 allocation = ₱8,000 cash + ₱2,000 historical vouchers (one adopted app voucher released before the cutoff, one external).
  const adopted = { releasedAt: at('2026-11-20T01:00:00Z'), openingSource: 'APP_VOUCHER', fundOpening: { openingCutoffAt: cutoff } };
  const external = { releasedAt: cutoff, openingSource: 'EXTERNAL', fundOpening: { openingCutoffAt: cutoff } };
  const input = {
    funding: [{ amount: 10000, receivedAt: cutoff }],
    spend: [
      { amount: 1500, releasedAt: getFundSpendAt(adopted), isApproved: true },
      { amount: 500, releasedAt: getFundSpendAt(external), isApproved: true },
    ],
    replenishments: [{ id: '9', amount: 2000, isOpen: true }],
  };

  it('counts an opening voucher from the opening cutoff, never from its earlier release', () => {
    expect(getFundSpendAt(adopted)).toEqual(cutoff);
    expect(getFundSpendAt({ ...adopted, releasedAt: at('2026-12-02T00:00:00Z') })).toEqual(at('2026-12-02T00:00:00Z'));
    expect(getFundSpendAt({ releasedAt: at('2026-11-20T01:00:00Z'), openingSource: null })).toEqual(at('2026-11-20T01:00:00Z'));
  });

  it('has no effect before the cutoff', () => {
    expect(summarizeFundBalance({ ...input, replenishmentReceipts: [], asOf: at('2026-11-30T00:00:00Z') })).toMatchObject({
      authorizedAmount: 0,
      expectedCashAmount: 0,
      outstandingPaidAmount: 0,
    });
  });

  it('starts at ₱8,000 cash and ₱2,000 outstanding, then partial and final replenishment restore ₱10,000 once', () => {
    const receipts = [
      { amount: 500, receivedAt: at('2026-12-03T00:00:00Z'), sourceId: '9' },
      { amount: 1500, receivedAt: at('2026-12-05T00:00:00Z'), sourceId: '9' },
    ];
    expect(summarizeFundBalance({ ...input, replenishmentReceipts: receipts, asOf: at('2026-12-01T01:00:00Z') })).toMatchObject({
      authorizedAmount: 10000,
      expectedCashAmount: 8000,
      outstandingPaidAmount: 2000,
      reservedAmount: 0,
    });
    expect(summarizeFundBalance({ ...input, replenishmentReceipts: receipts, asOf: at('2026-12-04T00:00:00Z') })).toMatchObject({
      expectedCashAmount: 8500,
      outstandingPaidAmount: 1500,
    });
    expect(summarizeFundBalance({ ...input, replenishmentReceipts: receipts, asOf: at('2026-12-06T00:00:00Z') })).toMatchObject({
      authorizedAmount: 10000,
      expectedCashAmount: 10000,
      outstandingPaidAmount: 0,
    });
  });

  it('does not count a received payment of an unreleased-check DV (receivedAt null) as replenishment', () => {
    const result = summarizeFundBalance({
      ...input,
      replenishmentReceipts: [{ amount: 2000, receivedAt: null, sourceId: '9' }],
      asOf: at('2026-12-06T00:00:00Z'),
    });
    expect(result).toMatchObject({ expectedCashAmount: 8000, outstandingPaidAmount: 2000, pendingReplenishmentAmount: 2000 });
  });
});
