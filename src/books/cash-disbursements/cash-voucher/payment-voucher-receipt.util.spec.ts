import { getCashVoucherReceivedAt, getDisbursementVoucherReceivedAt, isReceivedBy } from './payment-voucher-receipt.util';

const dv = (overrides: Record<string, unknown> = {}) =>
  ({
    status: 'POSTED',
    postedAt: new Date('2026-11-27T01:00:00+08:00'),
    amount: 4000,
    documentDate: new Date('2026-11-27'),
    creditAccountId: null,
    partyNameSnapshot: 'Custodian',
    paymentDetails: { checkNo: '000123' },
    details: [],
    checkReleases: [],
    ...overrides,
  }) as never;

describe('payment voucher receipt time', () => {
  it('receives a check DV only when its check is released, at the release time', () => {
    expect(getDisbursementVoucherReceivedAt(dv())).toBeNull();
    const releasedAt = new Date('2026-11-27T14:00:00+08:00');
    const received = getDisbursementVoucherReceivedAt(dv({ checkReleases: [{ checkNo: '000123', status: 'RELEASED', releasedAt }] }));
    expect(received).toEqual(releasedAt);
    // Requirement §21.3: a 10:00 AM count the same day must not see a check released at 2:00 PM.
    expect(isReceivedBy(received, new Date('2026-11-27T10:00:00+08:00'))).toBe(false);
    expect(isReceivedBy(received, new Date('2026-11-27T15:00:00+08:00'))).toBe(true);
  });

  it('receives a check-free DV when posted, a CV when its cash is released, and never a draft', () => {
    expect(getDisbursementVoucherReceivedAt(dv({ paymentDetails: {} }))).toEqual(new Date('2026-11-27T01:00:00+08:00'));
    expect(getCashVoucherReceivedAt({ status: 'POSTED', releasedAt: new Date('2026-11-27T09:00:00+08:00') })).toEqual(new Date('2026-11-27T09:00:00+08:00'));
    expect(getCashVoucherReceivedAt({ status: 'POSTED', releasedAt: null })).toBeNull();
    expect(getCashVoucherReceivedAt({ status: 'DRAFT', releasedAt: null })).toBeNull();
  });
});
