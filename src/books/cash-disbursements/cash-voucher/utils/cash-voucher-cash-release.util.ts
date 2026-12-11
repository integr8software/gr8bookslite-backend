import { CashVoucherStatus } from '#gr8neo/prisma/books';

/**
 * Cash Release of a Cash Voucher (decision 2026-12-02). The status is derived, not stored: the cash is released
 * when the CV is Posted or Closed and has a release date. There is no Cleared or Cancelled status for cash:
 * to void the cash, cancel the Cash Voucher.
 */
export const CashVoucherCashStatuses = ['UNRELEASED', 'RELEASED'] as const;
export type CashVoucherCashStatus = (typeof CashVoucherCashStatuses)[number];

export const CashVoucherCashStatusLabels: Record<CashVoucherCashStatus, string> = { UNRELEASED: 'Unreleased', RELEASED: 'Released' };

export const CashVoucherCashStatusTransitions: Record<CashVoucherCashStatus, CashVoucherCashStatus[]> = {
  UNRELEASED: ['RELEASED'],
  RELEASED: ['UNRELEASED'],
};

/** Cash can be released only after the CV is in the books. */
export const CashReleasableCashVoucherStatuses: CashVoucherStatus[] = [CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED];

type CashReleaseVoucher = { status: CashVoucherStatus | string; releasedAt: Date | null };

export const isCashVoucherReleased = (voucher: CashReleaseVoucher) =>
  (CashReleasableCashVoucherStatuses as string[]).includes(voucher.status) && voucher.releasedAt !== null;

export const getCashVoucherCashStatus = (voucher: CashReleaseVoucher): CashVoucherCashStatus => (isCashVoucherReleased(voucher) ? 'RELEASED' : 'UNRELEASED');

/** Clears the release when a CV leaves Posted (cancelled, returned for approval). */
export const ClearedCashRelease = { releasedAt: null, releasedTo: null, releasedByUserId: null, releaseRemarks: null } as const;
