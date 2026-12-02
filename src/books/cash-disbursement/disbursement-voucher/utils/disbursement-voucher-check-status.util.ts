import type { Prisma } from '#gr8neo/prisma/books';
import { listDisbursementVoucherChecks, normalizeCheckNo } from './disbursement-voucher-checks.util';

/** DV fields needed to list its checks and their release state. */
export const DisbursementVoucherCheckReleaseSelect = {
  amount: true,
  documentDate: true,
  creditAccountId: true,
  partyNameSnapshot: true,
  paymentDetails: true,
  details: {
    select: { accountId: true, checkNo: true, checkDate: true, credit: true, debit: true, netPayableAmount: true, partyNameSnapshot: true },
    orderBy: { lineNumber: 'asc' },
  },
  checkReleases: { select: { checkNo: true, status: true, releasedAt: true } },
} satisfies Prisma.DisbursementVoucherSelect;

/** Check status lifecycle. UNRELEASED is the default when no release row exists. */
export const DisbursementVoucherCheckStatuses = ['UNRELEASED', 'RELEASED', 'CLEARED', 'CANCELLED'] as const;
export type DisbursementVoucherCheckStatus = (typeof DisbursementVoucherCheckStatuses)[number];

export const DisbursementVoucherCheckStatusLabels: Record<DisbursementVoucherCheckStatus, string> = {
  UNRELEASED: 'Unreleased',
  RELEASED: 'Released',
  CLEARED: 'Cleared / Encashed',
  CANCELLED: 'Cancelled',
};

/** Allowed status changes. CLEARED and CANCELLED are final. */
export const DisbursementVoucherCheckStatusTransitions: Record<DisbursementVoucherCheckStatus, DisbursementVoucherCheckStatus[]> = {
  UNRELEASED: ['RELEASED', 'CANCELLED'],
  RELEASED: ['CLEARED', 'UNRELEASED', 'CANCELLED'],
  CLEARED: [],
  CANCELLED: [],
};

export const toDisbursementVoucherCheckStatus = (value: string | null | undefined): DisbursementVoucherCheckStatus =>
  (DisbursementVoucherCheckStatuses as readonly string[]).includes(value ?? '') ? (value as DisbursementVoucherCheckStatus) : 'UNRELEASED';

/** RELEASED and CLEARED mean the check was handed over to the payee. */
export const isCheckReleased = (status: string | null | undefined) => {
  const normalized = toDisbursementVoucherCheckStatus(status);
  return normalized === 'RELEASED' || normalized === 'CLEARED';
};

type CheckReleaseRow = { checkNo: string; status: string; releasedAt: Date | null };
type CheckReleaseVoucher = Parameters<typeof listDisbursementVoucherChecks>[0] & { checkReleases: CheckReleaseRow[] };

export type DisbursementVoucherCheckReleaseState = {
  /** True when the DV issued at least one check. A DV with no check (bank transfer, etc.) needs no release. */
  requiresChecks: boolean;
  /** True when every check is RELEASED or CLEARED (always true when no check is required). */
  allReleased: boolean;
  /** Release date of the last check released; null when not all checks are released or no check is required. */
  lastReleasedAt: Date | null;
  checkCount: number;
  releasedCount: number;
};

/** Release state of all checks on one Disbursement Voucher. */
export function getDisbursementVoucherCheckReleaseState(voucher: CheckReleaseVoucher): DisbursementVoucherCheckReleaseState {
  const checks = listDisbursementVoucherChecks(voucher);
  if (!checks.length) return { requiresChecks: false, allReleased: true, lastReleasedAt: null, checkCount: 0, releasedCount: 0 };
  let releasedCount = 0;
  let lastReleasedAt: Date | null = null;
  for (const check of checks) {
    const release = voucher.checkReleases.find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(check.checkNo));
    if (!release || !isCheckReleased(release.status)) continue;
    releasedCount += 1;
    if (release.releasedAt && (!lastReleasedAt || release.releasedAt > lastReleasedAt)) lastReleasedAt = release.releasedAt;
  }
  const allReleased = releasedCount === checks.length;
  return { requiresChecks: true, allReleased, lastReleasedAt: allReleased ? lastReleasedAt : null, checkCount: checks.length, releasedCount };
}
