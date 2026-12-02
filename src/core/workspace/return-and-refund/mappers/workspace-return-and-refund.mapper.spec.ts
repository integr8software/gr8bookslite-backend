import { BillingPaymentPurpose, BillingRefundStatus, BillingReturnRequestStatus, BillingReturnTargetType } from '#gr8neo/prisma/core';
import type { ReturnableAttemptRow, ReturnRequestRow } from '../prisma/workspace-return-and-refund.include';
import { isWithinCurrentPeriod, refundableInCents, suggestedReturnForAttempt, toReturnRequestItems } from './workspace-return-and-refund.mapper';

const now = new Date('2026-12-16T00:00:00Z');

function attempt(overrides: Partial<ReturnableAttemptRow> = {}): ReturnableAttemptRow {
  return {
    id: 7,
    companyId: 1,
    companySubscriptionId: 5,
    subscriptionInvoiceId: 9,
    purpose: BillingPaymentPurpose.ADDITIONAL_USER,
    amountInCents: 10000,
    confirmedAt: new Date('2026-12-01T00:00:00Z'),
    createdAt: new Date('2026-12-01T00:00:00Z'),
    subscriptionInvoice: {
      invoiceNumber: 'INV-0009',
      periodStartAt: new Date('2026-12-01T00:00:00Z'),
      periodEndAt: new Date('2026-12-31T00:00:00Z'),
    },
    companySubscription: { currentPeriodStartAt: new Date('2026-12-01T00:00:00Z'), nextBillingAt: new Date('2026-12-31T00:00:00Z') },
    refunds: [],
    ...overrides,
  } as ReturnableAttemptRow;
}

describe('workspace return-and-refund mapper', () => {
  it('refundable balance ignores failed refunds but subtracts pending and succeeded ones', () => {
    const row = attempt({
      refunds: [
        { amountInCents: 2000, status: BillingRefundStatus.SUCCEEDED },
        { amountInCents: 1000, status: BillingRefundStatus.PENDING },
        { amountInCents: 5000, status: BillingRefundStatus.FAILED },
      ],
    });
    expect(refundableInCents(row)).toBe(7000);
  });

  it('an add-on paid before the current period started is not returnable', () => {
    const old = attempt({ confirmedAt: new Date('2026-11-20T00:00:00Z') });
    expect(isWithinCurrentPeriod(old, 5, now)).toBe(false);
    expect(isWithinCurrentPeriod(attempt(), 5, now)).toBe(true);
  });

  it('a subscription payment is returnable only for the current subscription while its period runs', () => {
    const renewal = attempt({ purpose: BillingPaymentPurpose.RENEWAL });
    expect(isWithinCurrentPeriod(renewal, 5, now)).toBe(true);
    expect(isWithinCurrentPeriod(renewal, 6, now)).toBe(false);
    expect(isWithinCurrentPeriod(renewal, 5, new Date('2027-01-02T00:00:00Z'))).toBe(false);
  });

  it('suggests the unused share of the add-on from payment to next billing, capped at the refundable balance', () => {
    // Paid Dec 1, next billing Dec 31, now Dec 16 → half unused.
    expect(suggestedReturnForAttempt(attempt(), now)).toBe(5000);
    expect(suggestedReturnForAttempt(attempt({ refunds: [{ amountInCents: 8000, status: BillingRefundStatus.SUCCEEDED }] }), now)).toBe(2000);
  });

  it('pending requests get a live suggestion and removed targets fall back to "Removed item"', async () => {
    const base = {
      id: 1,
      companyId: 1,
      company: { name: 'Acme' },
      paymentAttempt: attempt(),
      paymentAttemptId: 7,
      reason: 'Not needed',
      notes: null,
      suggestedAmountInCents: 9999,
      approvedAmountInCents: null,
      reviewNotes: null,
      billingRefund: null,
      createdAt: now,
      reviewedAt: null,
      targetType: BillingReturnTargetType.USER,
      targetUnitId: null,
    };
    const rows = [
      { ...base, status: BillingReturnRequestStatus.PENDING_REVIEW, targetUserId: 42 },
      { ...base, id: 2, status: BillingReturnRequestStatus.REJECTED, targetUserId: 43 },
    ] as unknown as ReturnRequestRow[];
    const db = {
      user: { findMany: jest.fn().mockResolvedValue([{ id: 42, name: 'Ana' }]) },
      companyUnit: { findMany: jest.fn() },
    };

    jest.useFakeTimers().setSystemTime(now);
    try {
      const [pending, rejected] = await toReturnRequestItems(db as never, rows);
      expect(pending).toMatchObject({ targetLabel: 'Ana', suggestedAmountInCents: 5000 });
      expect(rejected).toMatchObject({ targetLabel: 'Removed item', suggestedAmountInCents: 9999 });
      expect(db.companyUnit.findMany).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
