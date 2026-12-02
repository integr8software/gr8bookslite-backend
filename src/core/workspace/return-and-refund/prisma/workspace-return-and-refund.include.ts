import { Prisma } from '#gr8neo/prisma/core';

export const ReturnableAttemptInclude = {
  subscriptionInvoice: { select: { invoiceNumber: true, periodStartAt: true, periodEndAt: true } },
  companySubscription: { select: { nextBillingAt: true, currentPeriodStartAt: true } },
  refunds: { select: { amountInCents: true, status: true } },
} satisfies Prisma.BillingPaymentAttemptInclude;

// The full attempt lets pending requests show a live suggested amount and lets approval re-check the billing period.
export const ReturnRequestInclude = {
  company: { select: { name: true } },
  paymentAttempt: { include: ReturnableAttemptInclude },
  billingRefund: { select: { status: true } },
} satisfies Prisma.BillingReturnRequestInclude;

export type ReturnRequestRow = Prisma.BillingReturnRequestGetPayload<{ include: typeof ReturnRequestInclude }>;
export type ReturnableAttemptRow = Prisma.BillingPaymentAttemptGetPayload<{ include: typeof ReturnableAttemptInclude }>;
