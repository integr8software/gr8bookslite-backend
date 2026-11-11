import { BillingCycle, BillingMode, CompanyStatus, Prisma, SubscriptionInvoiceStatus, SubscriptionStatus, SubscriptionUsageMetric } from '#gr8neo/prisma/core';
import { buildWorkspaceBillingSubscriptionSummary, mapWorkspaceBillingCompanySubscription } from './workspace-billing-subscription.mapper';

describe('workspace-billing-subscription.mapper', () => {
  const fixedNow = new Date('2026-06-05T12:00:00.000Z');

  it('maps company subscription pricing, branch and user add-ons, renewal state, and open invoice balance', () => {
    const mapped = mapWorkspaceBillingCompanySubscription(
      {
        id: 10,
        name: 'Gr8Books HQ',
        baseCurrencyCode: 'PHP',
        isActive: true,
        status: CompanyStatus.ACTIVE,
        createdAt: new Date('2025-06-01T00:00:00.000Z'),
        _count: {
          units: 4,
          memberships: 6,
        },
        createdByUser: { id: 1, name: 'Admin', email: 'admin@example.com' },
        billingPaymentMethods: [],
        subscriptions: [
          {
            id: 42,
            status: SubscriptionStatus.ACTIVE,
            billingCycle: BillingCycle.MONTHLY,
            billingMode: BillingMode.AUTO,
            externalPaymentMethodId: 'pm_card_4242',
            cancelAtPeriodEnd: false,
            startsAt: new Date('2025-06-01T00:00:00.000Z'),
            nextBillingAt: new Date('2026-06-01T00:00:00.000Z'),
            endsAt: new Date('2026-06-30T00:00:00.000Z'),
            trialEndsAt: null,
            plan: {
              id: 3,
              code: 'ACCOUNTING_AND_INVENTORY',
              name: 'Accounting and Inventory',
              currency: 'PHP',
              prices: [
                {
                  billingCycle: BillingCycle.MONTHLY,
                  priceInCents: 59900,
                  compareAtInCents: 79800,
                },
              ],
              usageRules: [
                { metric: SubscriptionUsageMetric.BRANCH, freeCount: 1, unitPriceInCents: 6000 },
                { metric: SubscriptionUsageMetric.USER, freeCount: 3, unitPriceInCents: 5000 },
              ],
              discountTiers: [{ metric: SubscriptionUsageMetric.BRANCH, thresholdCount: 4, discountPercent: new Prisma.Decimal(20) }],
            },
            planPrice: {
              billingCycle: BillingCycle.MONTHLY,
              priceInCents: 59900,
              compareAtInCents: 79800,
            },
            paymentMethods: [
              {
                id: 9,
                externalPaymentMethodId: 'pm_card_4242',
                type: 'card',
                brand: 'Visa',
                last4: '4242',
                expMonth: 8,
                expYear: 2028,
                isDefault: true,
              },
            ],
            invoices: [
              {
                id: 100,
                amountDueInCents: 18000,
                totalAmountInCents: 18000,
                status: SubscriptionInvoiceStatus.OPEN,
              },
            ],
          },
        ],
      } as never,
      fixedNow,
    );

    expect(mapped.companyId).toBe(10);
    expect(mapped.subscriptionId).toBe(42);
    expect(mapped.status).toBe(SubscriptionStatus.ACTIVE);
    expect(mapped.subscriptionStartDate).toBe('2025-06-01');
    expect(mapped.subscriptionEndDate).toBe('2026-06-30');
    expect(mapped.branchCount).toBe(4);
    expect(mapped.userCount).toBe(6);
    expect(mapped.pricing.baseAmountInCents).toBe(59900);
    expect(mapped.pricing.baseListAmountInCents).toBe(79800);
    expect(mapped.pricing.baseDiscountAmountInCents).toBe(19900);
    // Branches: 1 free, units 2 & 3 at 6000 = 12000, unit 4 at 4800 = 16800. Users: 3 free, 3 extra at 5000 = 15000.
    expect(mapped.pricing.addOnTotalInCents).toBe(31800);
    expect(mapped.pricing.totalDueInCents).toBe(91700);
    expect(mapped.renewal.state).toBe('OVERDUE');
    expect(mapped.renewal.daysUntil).toBe(-4);
    expect(mapped.paymentMethod?.last4).toBe('4242');
    expect(mapped.outstandingInCents).toBe(18000);
  });

  it('computes summary upcomingBillingInCents only for OVERDUE, DUE_TODAY, and DUE_SOON companies', () => {
    const overdueItem = mapWorkspaceBillingCompanySubscription(
      {
        id: 1,
        name: 'Overdue Co',
        baseCurrencyCode: 'PHP',
        isActive: true,
        status: CompanyStatus.ACTIVE,
        createdAt: fixedNow,
        _count: { units: 0, memberships: 1 },
        createdByUser: null,
        billingPaymentMethods: [],
        subscriptions: [
          {
            id: 11,
            status: SubscriptionStatus.PAST_DUE,
            billingCycle: BillingCycle.MONTHLY,
            billingMode: BillingMode.MANUAL,
            externalPaymentMethodId: null,
            cancelAtPeriodEnd: false,
            startsAt: fixedNow,
            nextBillingAt: new Date('2026-06-01T00:00:00.000Z'),
            endsAt: null,
            trialEndsAt: null,
            plan: {
              id: 1,
              code: 'ACC',
              name: 'Accounting',
              currency: 'PHP',
              prices: [{ billingCycle: BillingCycle.MONTHLY, priceInCents: 39900, compareAtInCents: null }],
              usageRules: [],
              discountTiers: [],
            },
            planPrice: null,
            paymentMethods: [],
            invoices: [{ id: 1, amountDueInCents: 39900, totalAmountInCents: 39900, status: SubscriptionInvoiceStatus.OPEN }],
          },
        ],
      } as never,
      fixedNow,
    );

    const scheduledItem = mapWorkspaceBillingCompanySubscription(
      {
        id: 2,
        name: 'Scheduled Co',
        baseCurrencyCode: 'PHP',
        isActive: true,
        status: CompanyStatus.ACTIVE,
        createdAt: fixedNow,
        _count: { units: 0, memberships: 1 },
        createdByUser: null,
        billingPaymentMethods: [],
        subscriptions: [
          {
            id: 12,
            status: SubscriptionStatus.ACTIVE,
            billingCycle: BillingCycle.MONTHLY,
            billingMode: BillingMode.AUTO,
            externalPaymentMethodId: null,
            cancelAtPeriodEnd: false,
            startsAt: fixedNow,
            nextBillingAt: new Date('2026-06-25T00:00:00.000Z'),
            endsAt: null,
            trialEndsAt: null,
            plan: {
              id: 2,
              code: 'INV',
              name: 'Inventory',
              currency: 'PHP',
              prices: [{ billingCycle: BillingCycle.MONTHLY, priceInCents: 49900, compareAtInCents: null }],
              usageRules: [],
              discountTiers: [],
            },
            planPrice: null,
            paymentMethods: [],
            invoices: [],
          },
        ],
      } as never,
      fixedNow,
    );

    const summary = buildWorkspaceBillingSubscriptionSummary([overdueItem, scheduledItem]);

    expect(summary.companyCount).toBe(2);
    expect(summary.upcomingBillingInCents).toBe(39900);
    expect(summary.outstandingInCents).toBe(39900);
    expect(summary.needsAttentionCount).toBe(1);
    expect(summary.pastDueCount).toBe(1);
    expect(summary.planSummaryLabel).toBe('Mixed company plans');
  });
});
