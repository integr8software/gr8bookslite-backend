import { BillingPaymentPurpose, BillingRefundStatus, BillingReturnTargetType } from '#gr8neo/prisma/core';
import type { ReturnableAttemptRow, ReturnRequestRow } from '../prisma/workspace-return-and-refund.include';
import type { WorkspaceReturnableItemResponseDto, WorkspaceReturnRequestItemResponseDto } from '../dto/workspace-return-and-refund-response.dto';
import { suggestReturnAmountInCents } from '../utils/return-proration.util';

// RENEWAL_ADDON and ADDITIONAL_COMPANY are deliberately absent: neither is returnable yet (an additional-company payment's companyId is the buying company, not the created one).
export const ReturnTargetTypeByPurpose: Partial<Record<BillingPaymentPurpose, BillingReturnTargetType>> = {
  [BillingPaymentPurpose.ADDITIONAL_USER]: BillingReturnTargetType.USER,
  [BillingPaymentPurpose.ADDITIONAL_BRANCH]: BillingReturnTargetType.BRANCH,
  [BillingPaymentPurpose.ADDITIONAL_SATELLITE]: BillingReturnTargetType.SATELLITE,
  [BillingPaymentPurpose.ONBOARDING]: BillingReturnTargetType.SUBSCRIPTION,
  [BillingPaymentPurpose.RENEWAL]: BillingReturnTargetType.SUBSCRIPTION,
};

// Same rule as BillingRefundService: failed refunds release their reservation.
export function refundableInCents(attempt: Pick<ReturnableAttemptRow, 'amountInCents' | 'refunds'>): number {
  const reserved = attempt.refunds.filter((refund) => refund.status !== BillingRefundStatus.FAILED).reduce((sum, refund) => sum + refund.amountInCents, 0);
  return attempt.amountInCents - reserved;
}

// Add-ons count only from the current billing period; subscription payments only for the current subscription while its paid period runs.
export function isWithinCurrentPeriod(attempt: ReturnableAttemptRow, currentSubscriptionId: number | null | undefined, now: Date): boolean {
  if (ReturnTargetTypeByPurpose[attempt.purpose] === BillingReturnTargetType.SUBSCRIPTION) {
    const periodEndAt = attempt.subscriptionInvoice.periodEndAt;
    return attempt.companySubscriptionId === (currentSubscriptionId ?? null) && (!periodEndAt || periodEndAt > now);
  }
  const periodStartAt = attempt.companySubscription?.currentPeriodStartAt;
  return !periodStartAt || (attempt.confirmedAt ?? attempt.createdAt) >= periodStartAt;
}

export function suggestedReturnForAttempt(attempt: ReturnableAttemptRow, now: Date): number {
  const addOn = attempt.purpose !== BillingPaymentPurpose.ONBOARDING && attempt.purpose !== BillingPaymentPurpose.RENEWAL;
  return suggestReturnAmountInCents({
    refundableInCents: refundableInCents(attempt),
    amountInCents: attempt.amountInCents,
    periodStartAt: addOn ? (attempt.confirmedAt ?? attempt.createdAt) : attempt.subscriptionInvoice.periodStartAt,
    periodEndAt: addOn ? (attempt.companySubscription?.nextBillingAt ?? null) : attempt.subscriptionInvoice.periodEndAt,
    now,
  });
}

function invoiceNoOf(invoice: { invoiceNumber: string | null }, invoiceId: number): string {
  return invoice.invoiceNumber ?? `INV-${invoiceId}`;
}

export function mapReturnRequest(row: ReturnRequestRow, targetLabel: string): WorkspaceReturnRequestItemResponseDto {
  return {
    id: row.id,
    companyId: row.companyId,
    companyName: row.company.name,
    targetType: row.targetType,
    targetLabel,
    invoiceNo: invoiceNoOf(row.paymentAttempt.subscriptionInvoice, row.paymentAttempt.subscriptionInvoiceId),
    reason: row.reason,
    notes: row.notes,
    suggestedAmountInCents: row.suggestedAmountInCents,
    approvedAmountInCents: row.approvedAmountInCents,
    status: row.status,
    reviewNotes: row.reviewNotes,
    refundStatus: row.billingRefund?.status ?? null,
    createdAt: row.createdAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  };
}

export function mapReturnableItem(
  attempt: ReturnableAttemptRow,
  companyName: string,
  targetType: BillingReturnTargetType,
  targets: { id: number; label: string }[],
  now: Date,
): WorkspaceReturnableItemResponseDto {
  return {
    companyId: attempt.companyId,
    companyName,
    paymentAttemptId: attempt.id,
    invoiceNo: invoiceNoOf(attempt.subscriptionInvoice, attempt.subscriptionInvoiceId),
    paidAt: (attempt.confirmedAt ?? attempt.createdAt).toISOString(),
    amountInCents: attempt.amountInCents,
    refundableInCents: refundableInCents(attempt),
    suggestedAmountInCents: suggestedReturnForAttempt(attempt, now),
    targetType,
    targets,
  };
}
