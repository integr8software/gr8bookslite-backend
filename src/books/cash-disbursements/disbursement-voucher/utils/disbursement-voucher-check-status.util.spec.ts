import { getDisbursementVoucherCheckReleaseState, isCheckReleased } from './disbursement-voucher-check-status.util';

const voucher = (paymentDetails: Record<string, unknown>, details: Array<Record<string, unknown>>, checkReleases: Array<Record<string, unknown>>) =>
  ({
    amount: '3000.00',
    documentDate: new Date('2026-11-20T00:00:00.000Z'),
    creditAccountId: 900n,
    partyNameSnapshot: 'Ana Custodian',
    paymentDetails,
    details,
    checkReleases,
  }) as never;

const line = (checkNo: string, credit: number) => ({
  accountId: 900n,
  checkNo,
  checkDate: null,
  credit,
  debit: 0,
  netPayableAmount: 0,
  partyNameSnapshot: null,
});

describe('disbursement voucher check status', () => {
  it('counts RELEASED and CLEARED as released', () => {
    expect(isCheckReleased('RELEASED')).toBe(true);
    expect(isCheckReleased('CLEARED')).toBe(true);
    expect(isCheckReleased('UNRELEASED')).toBe(false);
    expect(isCheckReleased('CANCELLED')).toBe(false);
    expect(isCheckReleased(null)).toBe(false);
  });

  it('needs no release when the DV issued no check', () => {
    expect(getDisbursementVoucherCheckReleaseState(voucher({ bankName: 'BDO' }, [], []))).toMatchObject({ requiresChecks: false, allReleased: true });
  });

  it('waits until every check on a multi-check DV is released, then uses the last release date', () => {
    const details = [line('1001', 1000), line('1002', 2000)];
    const multi = { isMultiCheckNumber: true, bankName: 'BDO' };
    const oneReleased = [{ checkNo: '1001', status: 'RELEASED', releasedAt: new Date('2026-11-21') }];
    expect(getDisbursementVoucherCheckReleaseState(voucher(multi, details, oneReleased))).toMatchObject({
      requiresChecks: true,
      allReleased: false,
      lastReleasedAt: null,
      checkCount: 2,
      releasedCount: 1,
    });

    const allReleased = [...oneReleased, { checkNo: '1002', status: 'CLEARED', releasedAt: new Date('2026-11-23') }];
    expect(getDisbursementVoucherCheckReleaseState(voucher(multi, details, allReleased))).toMatchObject({
      allReleased: true,
      lastReleasedAt: new Date('2026-11-23'),
      releasedCount: 2,
    });
  });

  it('treats a cancelled check as not released', () => {
    const state = getDisbursementVoucherCheckReleaseState(voucher({ checkNo: '000123' }, [], [{ checkNo: '000123', status: 'CANCELLED', releasedAt: null }]));
    expect(state).toMatchObject({ requiresChecks: true, allReleased: false });
  });
});
