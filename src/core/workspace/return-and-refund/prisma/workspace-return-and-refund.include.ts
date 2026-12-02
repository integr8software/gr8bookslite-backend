import { Prisma } from '#gr8neo/prisma/core';

export const ReturnRequestInclude = {
  company: { select: { name: true } },
  paymentAttempt: { select: { subscriptionInvoiceId: true, subscriptionInvoice: { select: { invoiceNumber: true } } } },
  billingRefund: { select: { status: true } },
} satisfies Prisma.BillingReturnRequestInclude;

export const ReturnableAttemptInclude = {
  subscriptionInvoice: { select: { invoiceNumber: true, periodStartAt: true, periodEndAt: true } },
  companySubscription: { select: { nextBillingAt: true, currentPeriodStartAt: true } },
  refunds: { select: { amountInCents: true, status: true } },
} satisfies Prisma.BillingPaymentAttemptInclude;

export type ReturnRequestRow = Prisma.BillingReturnRequestGetPayload<{ include: typeof ReturnRequestInclude }>;
export type ReturnableAttemptRow = Prisma.BillingPaymentAttemptGetPayload<{ include: typeof ReturnableAttemptInclude }>;
