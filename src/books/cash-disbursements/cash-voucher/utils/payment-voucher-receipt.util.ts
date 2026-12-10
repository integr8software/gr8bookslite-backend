import { CashVoucherStatus, DisbursementVoucherStatus } from '#gr8neo/prisma/books';
import { getDisbursementVoucherCheckReleaseState } from '../../disbursement-voucher/utils/disbursement-voucher-check-status.util';
import { listDisbursementVoucherChecks, normalizeCheckNo } from '../../disbursement-voucher/utils/disbursement-voucher-checks.util';

/** Payment vouchers whose money reached the payee can only be these statuses. */
export const ReceivablePaymentVoucherStatuses = {
  cash: [CashVoucherStatus.POSTED, CashVoucherStatus.CLOSED] as CashVoucherStatus[],
  disbursement: [DisbursementVoucherStatus.POSTED, DisbursementVoucherStatus.CLOSED] as DisbursementVoucherStatus[],
};

type ReceiptCashVoucher = { status: CashVoucherStatus; releasedAt: Date | null };
type ReceiptDisbursementVoucher = Parameters<typeof getDisbursementVoucherCheckReleaseState>[0] & {
  status: DisbursementVoucherStatus;
  postedAt: Date | null;
};

/**
 * When the payee (the fund custodian) received the money (decision 2026-11-28):
 * - Cash Voucher: when its cash is released (decision 2026-12-02; was "when it is posted").
 * - Disbursement Voucher with checks: when its last check is RELEASED or CLEARED (all checks must be released),
 *   the same gate Cash Advance uses. A DV without checks (bank transfer) is received when posted.
 * Returns null while the money has not been received.
 */
export function getCashVoucherReceivedAt(voucher: ReceiptCashVoucher): Date | null {
  return ReceivablePaymentVoucherStatuses.cash.includes(voucher.status) ? voucher.releasedAt : null;
}

export function getDisbursementVoucherReceivedAt(voucher: ReceiptDisbursementVoucher): Date | null {
  if (!ReceivablePaymentVoucherStatuses.disbursement.includes(voucher.status)) return null;
  const checks = getDisbursementVoucherCheckReleaseState(voucher);
  if (!checks.requiresChecks) return voucher.postedAt;
  return checks.allReleased ? (checks.lastReleasedAt ?? voucher.postedAt) : null;
}

/**
 * When the custodian can spend the money (decision 2026-12-02): a fund check is held, not cash, until it is
 * encashed, recorded as CLEARED on Cash and Check Release. Cash and transfers are spendable once received.
 * Returns null while any check is not cleared.
 */
export function getDisbursementVoucherEncashedAt(voucher: ReceiptDisbursementVoucher & { checkReleases: Array<{ clearedAt: Date | null }> }): Date | null {
  const releases = voucher.checkReleases as unknown as Array<{ checkNo: string; status: string; clearedAt: Date | null }>;
  const receivedAt = getDisbursementVoucherReceivedAt(voucher);
  if (!receivedAt || !getDisbursementVoucherCheckReleaseState(voucher).requiresChecks) return receivedAt;
  const checkNos = new Set(listDisbursementVoucherChecks(voucher).map((check) => normalizeCheckNo(check.checkNo)));
  let encashedAt: Date | null = null;
  for (const checkNo of checkNos) {
    const release = releases.find((item) => normalizeCheckNo(item.checkNo) === checkNo);
    if (release?.status !== 'CLEARED' || !release.clearedAt) return null;
    if (!encashedAt || release.clearedAt > encashedAt) encashedAt = release.clearedAt;
  }
  return encashedAt;
}

/** True when the money was received at or before the cutoff. */
export const isReceivedBy = (receivedAt: Date | null, asOf: Date) => receivedAt !== null && receivedAt.getTime() <= asOf.getTime();
