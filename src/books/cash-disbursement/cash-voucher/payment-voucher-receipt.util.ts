import { CashVoucherStatus, DisbursementVoucherStatus } from '#gr8neo/prisma/books';
import { getDisbursementVoucherCheckReleaseState } from '../disbursement-voucher/utils/disbursement-voucher-check-status.util';

/** Payment vouchers whose money reached the payee can only be these statuses. */
export const ReceivablePaymentVoucherStatuses = {
  cash: [CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED] as CashVoucherStatus[],
  disbursement: [DisbursementVoucherStatus.POSTED, DisbursementVoucherStatus.CLOSED] as DisbursementVoucherStatus[],
};

type ReceiptCashVoucher = { status: CashVoucherStatus; postedAt: Date | null };
type ReceiptDisbursementVoucher = Parameters<typeof getDisbursementVoucherCheckReleaseState>[0] & {
  status: DisbursementVoucherStatus;
  postedAt: Date | null;
};

/**
 * When the payee (the fund custodian) received the money (decision 2026-11-28):
 * - Cash Voucher: when it is posted.
 * - Disbursement Voucher with checks: when its last check is RELEASED or CLEARED (all checks must be released),
 *   the same gate Cash Advance uses. A DV without checks (bank transfer) is received when posted.
 * Returns null while the money has not been received.
 */
export function getCashVoucherReceivedAt(voucher: ReceiptCashVoucher): Date | null {
  return ReceivablePaymentVoucherStatuses.cash.includes(voucher.status) ? voucher.postedAt : null;
}

export function getDisbursementVoucherReceivedAt(voucher: ReceiptDisbursementVoucher): Date | null {
  if (!ReceivablePaymentVoucherStatuses.disbursement.includes(voucher.status)) return null;
  const checks = getDisbursementVoucherCheckReleaseState(voucher);
  if (!checks.requiresChecks) return voucher.postedAt;
  return checks.allReleased ? (checks.lastReleasedAt ?? voucher.postedAt) : null;
}

/** True when the money was received at or before the cutoff. */
export const isReceivedBy = (receivedAt: Date | null, asOf: Date) => receivedAt !== null && receivedAt.getTime() <= asOf.getTime();
