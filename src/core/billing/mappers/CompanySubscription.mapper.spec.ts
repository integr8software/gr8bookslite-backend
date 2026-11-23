import { BillingCycle, BillingMode, BillingProvider, SubscriptionStatus } from '#gr8neo/prisma/core';
import { mapCompanySubscription } from './CompanySubscription.mapper';

describe('mapCompanySubscription', () => {
  const baseSubscription = {
    id: 101,
    billingCycle: BillingCycle.MONTHLY,
    billingProvider: BillingProvider.PAYMONGO,
    billingMode: BillingMode.AUTO,
    autoRenew: true,
    startsAt: new Date('2026-01-01T00:00:00.000Z'),
    trialEndsAt: null,
    currentPeriodStartAt: new Date('2026-01-01T00:00:00.000Z'),
    nextBillingAt: null,
    endsAt: null,
    canceledAt: null,
    cancelAtPeriodEnd: false,
    failureCode: null,
    failureMessage: null,
    externalCustomerId: null,
    externalSubscriptionId: null,
    externalPlanId: null,
    externalPaymentMethodId: null,
    latestInvoiceExternalId: null,
    latestPaymentIntentId: null,
    planPrice: null,
    billingCustomer: null,
    paymentMethods: [],
    invoices: [],
    plan: {
      code: 'PRO',
      name: 'Pro Plan',
      description: null,
      currency: 'PHP',
      trialDays: 14,
      prices: [],
      usageRules: [],
      discountTiers: [],
      systems: [],
    },
  };

  it('maps status as EXPIRED when an active subscription has endsAt in the past', () => {
    const result = mapCompanySubscription({
      ...baseSubscription,
      status: SubscriptionStatus.ACTIVE,
      endsAt: new Date('2020-01-01T00:00:00.000Z'),
    } as never);

    expect(result.status).toBe(SubscriptionStatus.EXPIRED);
  });

  it('preserves ACTIVE status when an active subscription endsAt is in the future', () => {
    const result = mapCompanySubscription({
      ...baseSubscription,
      status: SubscriptionStatus.ACTIVE,
      endsAt: new Date(Date.now() + 86400000),
    } as never);

    expect(result.status).toBe(SubscriptionStatus.ACTIVE);
  });

  it('maps status as EXPIRED when a trialing subscription has trialEndsAt in the past', () => {
    const result = mapCompanySubscription({
      ...baseSubscription,
      status: SubscriptionStatus.TRIALING,
      trialEndsAt: new Date('2020-01-01T00:00:00.000Z'),
    } as never);

    expect(result.status).toBe(SubscriptionStatus.EXPIRED);
  });

  it('exposes only enabled, active plan system codes', () => {
    const system = (code: string, isEnabled: boolean, isActive: boolean) => ({ isEnabled, system: { code, isActive, modules: [] } });
    const result = mapCompanySubscription({
      ...baseSubscription,
      status: SubscriptionStatus.ACTIVE,
      plan: {
        ...baseSubscription.plan,
        systems: [system('BOOKS', true, true), system('PAYROLL', false, true), system('CRM', true, false)],
      },
    } as never);

    expect(result.plan.systemCodes).toEqual(['BOOKS']);
  });
});
