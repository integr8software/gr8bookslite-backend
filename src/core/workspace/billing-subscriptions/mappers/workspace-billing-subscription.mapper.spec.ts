import {
  BillingCycle,
  BillingMode,
  BillingPaymentAttemptStatus,
  BillingPaymentPurpose,
  BillingProvider,
  BillingRefundStatus,
  CompanyStatus,
  CompanyUnitType,
  Prisma,
  SubscriptionInvoiceStatus,
  SubscriptionStatus,
  SubscriptionUsageMetric,
} from '#gr8neo/prisma/core';
import { buildWorkspaceBillingSubscriptionSummary, mapWorkspaceBillingCompanySubscription } from './workspace-billing-subscription.mapper';

describe('workspace-billing-subscription.mapper', () => {
  const fixedNow = new Date('2026-06-05T12:00:00.000Z');

  function buildRefundCompany(overrides: Record<string, unknown> = {}, attemptOverrides: Record<string, unknown> = {}) {
    const paidAt = new Date('2026-06-01T00:00:00.000Z');
    const invoice = {
      id: 7,
      invoiceNumber: 'GBN-INV-7',
      externalInvoiceId: null,
      externalPaymentIntentId: null,
      billingProvider: BillingProvider.PAYMONGO,
      status: SubscriptionInvoiceStatus.PAID,
      purpose: BillingPaymentPurpose.ADDITIONAL_USER,
      billingMode: BillingMode.MANUAL,
      billingReason: null,
      billingCycle: BillingCycle.MONTHLY,
      description: 'Extra user',
      totalAmountInCents: 10000,
      amountDueInCents: 0,
      amountPaidInCents: 10000,
      currency: 'PHP',
      issuedAt: paidAt,
      dueAt: null,
      paidAt,
      periodStartAt: null,
      periodEndAt: null,
      rawProviderPayload: null,
      paymentAttempts: [],
    };
    return {
      id: 1,
      name: 'Gr8Books HQ',
      baseCurrencyCode: 'PHP',
      isActive: true,
      status: CompanyStatus.ACTIVE,
      createdAt: paidAt,
      _count: { units: 0, memberships: 0 },
      units: [],
      memberships: [],
      createdByUser: null,
      billingPaymentMethods: [],
      subscriptions: [],
      billingPaymentAttempts: [
        {
          id: 70,
          subscriptionInvoiceId: 7,
          companyId: 1,
          billingMode: BillingMode.MANUAL,
          billingProvider: BillingProvider.PAYMONGO,
          status: BillingPaymentAttemptStatus.PAID,
          amountInCents: 10000,
          currency: 'PHP',
          externalPaymentId: 'pay_1',
          confirmedAt: paidAt,
          createdAt: paidAt,
          rawProviderPayload: null,
          refunds: [],
          subscriptionInvoice: invoice,
          ...attemptOverrides,
        },
      ],
      ...overrides,
    };
  }

  function withRefunds(refunds: { amountInCents: number; status: string }[]) {
    return buildRefundCompany({}, { refunds });
  }

  it('reports partial refund on a paid attempt', () => {
    const mapped = mapWorkspaceBillingCompanySubscription(
      withRefunds([
        { amountInCents: 3000, status: BillingRefundStatus.SUCCEEDED },
        { amountInCents: 2000, status: BillingRefundStatus.FAILED },
      ]) as never,
      fixedNow,
    );

    expect(mapped.payments[0]).toMatchObject({ refundedInCents: 3000, refundableInCents: 7000, status: 'PAID' });
  });

  it('counts pending refunds as used, matching the refund service balance rule', () => {
    const mapped = mapWorkspaceBillingCompanySubscription(withRefunds([{ amountInCents: 4000, status: BillingRefundStatus.PENDING }]) as never, fixedNow);

    expect(mapped.payments[0]).toMatchObject({ refundedInCents: 4000, refundableInCents: 6000 });
  });

  it('marks a fully refunded payment REFUNDED with zero refundable', () => {
    const mapped = mapWorkspaceBillingCompanySubscription(withRefunds([{ amountInCents: 10000, status: BillingRefundStatus.SUCCEEDED }]) as never, fixedNow);

    expect(mapped.payments[0]).toMatchObject({ refundedInCents: 10000, refundableInCents: 0, status: 'REFUNDED' });
    // The refunded attempt still covers its invoice, so no fallback row is added.
    expect(mapped.payments).toHaveLength(1);
  });

  it('paid-invoice fallback rows are not refundable', () => {
    // A FAILED attempt on a PAID invoice leaves the invoice without a paid attempt, so it surfaces as a fallback row.
    const company = buildRefundCompany({}, { status: BillingPaymentAttemptStatus.FAILED });
    const mapped = mapWorkspaceBillingCompanySubscription(company as never, fixedNow);

    expect(mapped.payments.find((payment) => payment.status === 'PAID')).toMatchObject({ id: 7, refundedInCents: 0, refundableInCents: 0 });
  });

  it('shows a free add-on as a zero invoice without a payment row or payment method', () => {
    const free = buildRefundCompany({
      billingPaymentAttempts: [],
      billingPaymentMethods: [
        { id: 9, externalPaymentMethodId: 'pm_1', type: 'card', brand: 'Visa', last4: '4242', expMonth: 8, expYear: 2028, isDefault: true },
      ],
      subscriptions: [
        {
          id: 42,
          status: SubscriptionStatus.ACTIVE,
          billingCycle: BillingCycle.MONTHLY,
          billingMode: BillingMode.AUTO,
          externalPaymentMethodId: 'pm_1',
          startsAt: new Date('2026-06-01T00:00:00.000Z'),
          nextBillingAt: new Date('2026-07-01T00:00:00.000Z'),
          endsAt: new Date('2026-07-01T00:00:00.000Z'),
          plan: { id: 3, code: 'P', name: 'Plan', currency: 'PHP', prices: [], usageRules: [], discountTiers: [] },
          planPrice: null,
          addOns: [],
          paymentMethods: [],
          invoices: [
            {
              ...buildRefundCompany().billingPaymentAttempts[0].subscriptionInvoice,
              description: 'Additional user: Ana (no charge)',
              totalAmountInCents: 0,
              amountPaidInCents: 0,
            },
          ],
        },
      ],
    });

    const mapped = mapWorkspaceBillingCompanySubscription(free as never, fixedNow);

    expect(mapped.invoices).toEqual([expect.objectContaining({ amountInCents: 0, status: 'PAID', paymentMethodDisplay: null })]);
    expect(mapped.payments).toEqual([]);
  });

  it('keeps listing an owner seat that was already scheduled for removal so it can be undone', () => {
    const mapped = mapWorkspaceBillingCompanySubscription(
      buildRefundCompany({
        createdByUser: { id: 1, name: 'Ana', email: 'ana@example.com' },
        memberships: [{ userId: 1, role: 'ADMIN', cancelAtPeriodEnd: true, user: { name: 'Ana', email: 'ana@example.com' } }],
      }) as never,
      fixedNow,
    );

    expect(mapped.cancellableAddOns.users.map((user) => user.userId)).toEqual([1]);
  });

  it('counts satellites from active units', () => {
    const mapped = mapWorkspaceBillingCompanySubscription(
      buildRefundCompany({
        _count: { units: 2, memberships: 1 },
        units: [{ type: CompanyUnitType.BRANCH }, { type: CompanyUnitType.SATELLITE }],
      }) as never,
      fixedNow,
    );

    expect(mapped.satelliteCount).toBe(1);
  });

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
        billingPaymentAttempts: [],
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
                invoiceNumber: 'GBN-INV-100',
                externalInvoiceId: null,
                externalPaymentIntentId: null,
                billingProvider: BillingProvider.PAYMONGO,
                purpose: BillingPaymentPurpose.RENEWAL,
                billingMode: BillingMode.AUTO,
                billingReason: 'renewal',
                planCode: 'ACCOUNTING_AND_INVENTORY',
                planName: 'Accounting and Inventory',
                billingCycle: BillingCycle.MONTHLY,
                description: 'Monthly renewal',
                currency: 'PHP',
                amountDueInCents: 18000,
                amountPaidInCents: 0,
                totalAmountInCents: 18000,
                issuedAt: new Date('2026-06-01T00:00:00.000Z'),
                dueAt: new Date('2026-06-01T00:00:00.000Z'),
                paidAt: null,
                periodStartAt: new Date('2026-06-01T00:00:00.000Z'),
                periodEndAt: new Date('2026-06-30T00:00:00.000Z'),
                rawProviderPayload: null,
                status: SubscriptionInvoiceStatus.OPEN,
                paymentAttempts: [],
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
    expect(mapped.pricing.addOnTotalInCents).toBe(26800); // the owner is one of the 6 users and is not billed
    expect(mapped.pricing.totalDueInCents).toBe(86700);
    expect(mapped.renewal.state).toBe('OVERDUE');
    expect(mapped.renewal.daysUntil).toBe(-4);
    expect(mapped.paymentMethod?.last4).toBe('4242');
    expect(mapped.outstandingInCents).toBe(18000);
    expect(mapped.invoices).toHaveLength(1);
    expect(mapped.invoices[0]?.invoiceNo).toBe('GBN-INV-100');
  });

  it('adds granted module add-ons on top of the plan price and lists them', () => {
    const mapped = mapWorkspaceBillingCompanySubscription(
      {
        id: 10,
        name: 'Gr8Books HQ',
        baseCurrencyCode: 'PHP',
        isActive: true,
        status: CompanyStatus.ACTIVE,
        createdAt: new Date('2025-06-01T00:00:00.000Z'),
        _count: { units: 0, memberships: 0 },
        createdByUser: null,
        billingPaymentMethods: [],
        billingPaymentAttempts: [],
        subscriptions: [
          {
            id: 42,
            status: SubscriptionStatus.ACTIVE,
            billingCycle: BillingCycle.YEARLY,
            billingMode: BillingMode.MANUAL,
            externalPaymentMethodId: null,
            cancelAtPeriodEnd: false,
            startsAt: new Date('2026-01-01T00:00:00.000Z'),
            nextBillingAt: new Date('2027-01-01T00:00:00.000Z'),
            endsAt: new Date('2027-01-01T00:00:00.000Z'),
            trialEndsAt: null,
            plan: {
              id: 3,
              code: 'PLAN',
              name: 'Plan',
              currency: 'PHP',
              prices: [{ billingCycle: BillingCycle.YEARLY, priceInCents: 600000, compareAtInCents: null }],
              usageRules: [],
              discountTiers: [],
            },
            planPrice: null,
            addOns: [
              {
                addOnId: 7,
                billingCycle: BillingCycle.YEARLY,
                priceInCents: 1000000,
                addOn: { name: 'Advanced Reporting', prices: [] },
              },
            ],
            paymentMethods: [],
            invoices: [],
          },
        ],
      } as never,
      fixedNow,
    );

    expect(mapped.moduleAddOns).toEqual([{ addOnId: 7, name: 'Advanced Reporting', billingAmountInCents: 1000000 }]);
    expect(mapped.pricing.addOnTotalInCents).toBe(1000000);
    expect(mapped.pricing.totalDueInCents).toBe(1600000);
  });

  it('does not bill or list the company owner as a user add-on', () => {
    const mapped = mapWorkspaceBillingCompanySubscription(
      {
        id: 10,
        name: 'Gr8Books HQ',
        baseCurrencyCode: 'PHP',
        isActive: true,
        status: CompanyStatus.ACTIVE,
        createdAt: new Date('2025-06-01T00:00:00.000Z'),
        _count: { units: 0, memberships: 2 },
        units: [],
        memberships: [
          { userId: 1, role: 'ADMIN', cancelAtPeriodEnd: false, user: { name: 'Ana', email: 'ana@example.com' } },
          { userId: 3, role: 'ADMIN', cancelAtPeriodEnd: false, user: { name: 'Cy', email: 'cy@example.com' } },
        ],
        createdByUser: { id: 1, name: 'Ana', email: 'ana@example.com' },
        billingPaymentMethods: [],
        billingPaymentAttempts: [],
        subscriptions: [
          {
            id: 42,
            status: SubscriptionStatus.ACTIVE,
            billingCycle: BillingCycle.MONTHLY,
            billingMode: BillingMode.MANUAL,
            externalPaymentMethodId: null,
            cancelAtPeriodEnd: false,
            startsAt: new Date('2026-06-01T00:00:00.000Z'),
            nextBillingAt: new Date('2026-07-01T00:00:00.000Z'),
            endsAt: new Date('2026-07-01T00:00:00.000Z'),
            trialEndsAt: null,
            plan: {
              id: 3,
              code: 'PLAN',
              name: 'Plan',
              currency: 'PHP',
              prices: [{ billingCycle: BillingCycle.MONTHLY, priceInCents: 50000, compareAtInCents: null }],
              usageRules: [{ metric: SubscriptionUsageMetric.USER, freeCount: 0, unitPriceInCents: 5000 }],
              discountTiers: [],
            },
            planPrice: null,
            addOns: [],
            paymentMethods: [],
            invoices: [],
          },
        ],
      } as never,
      fixedNow,
    );

    expect(mapped.userCount).toBe(2);
    expect(mapped.pricing.addOnTotalInCents).toBe(5000);
    expect(mapped.cancellableAddOns.users.map((user) => user.userId)).toEqual([3]);
  });

  it('lists cancellable add-ons and leaves the scheduled ones out of the next renewal total', () => {
    const mapped = mapWorkspaceBillingCompanySubscription(
      {
        id: 10,
        name: 'Gr8Books HQ',
        baseCurrencyCode: 'PHP',
        isActive: true,
        status: CompanyStatus.ACTIVE,
        createdAt: new Date('2025-06-01T00:00:00.000Z'),
        _count: { units: 2, memberships: 3 },
        units: [
          { id: 4, name: 'Cebu', type: CompanyUnitType.BRANCH, cancelAtPeriodEnd: true },
          { id: 5, name: 'Mall Kiosk', type: CompanyUnitType.SATELLITE, cancelAtPeriodEnd: false },
        ],
        memberships: [
          { userId: 1, role: 'ADMIN', cancelAtPeriodEnd: false, user: { name: 'Ana', email: 'ana@example.com' } },
          { userId: 2, role: 'USER', cancelAtPeriodEnd: true, user: { name: 'Ben', email: 'ben@example.com' } },
          { userId: 3, role: 'USER', cancelAtPeriodEnd: false, user: { name: 'Cy', email: 'cy@example.com' } },
        ],
        createdByUser: null,
        billingPaymentMethods: [],
        billingPaymentAttempts: [],
        subscriptions: [
          {
            id: 42,
            status: SubscriptionStatus.ACTIVE,
            billingCycle: BillingCycle.MONTHLY,
            billingMode: BillingMode.MANUAL,
            externalPaymentMethodId: null,
            cancelAtPeriodEnd: false,
            startsAt: new Date('2026-06-01T00:00:00.000Z'),
            nextBillingAt: new Date('2026-07-01T00:00:00.000Z'),
            endsAt: new Date('2026-07-01T00:00:00.000Z'),
            trialEndsAt: null,
            plan: {
              id: 3,
              code: 'PLAN',
              name: 'Plan',
              currency: 'PHP',
              prices: [{ billingCycle: BillingCycle.MONTHLY, priceInCents: 50000, compareAtInCents: null }],
              usageRules: [
                { metric: SubscriptionUsageMetric.BRANCH, freeCount: 0, unitPriceInCents: 6000 },
                { metric: SubscriptionUsageMetric.USER, freeCount: 0, unitPriceInCents: 5000 },
              ],
              discountTiers: [],
            },
            planPrice: null,
            addOns: [
              {
                id: 70,
                addOnId: 7,
                billingCycle: BillingCycle.MONTHLY,
                priceInCents: 20000,
                cancelAtPeriodEnd: false,
                addOn: { name: 'Reporting', prices: [] },
              },
              { id: 71, addOnId: 8, billingCycle: BillingCycle.MONTHLY, priceInCents: 30000, cancelAtPeriodEnd: true, addOn: { name: 'Payroll', prices: [] } },
            ],
            paymentMethods: [],
            invoices: [],
          },
        ],
      } as never,
      fixedNow,
    );

    // Current counts are unchanged; the renewal bills 1 branch, 2 users and the Reporting module only.
    expect(mapped.branchCount).toBe(2);
    expect(mapped.userCount).toBe(3);
    expect(mapped.moduleAddOns).toEqual([{ addOnId: 7, name: 'Reporting', billingAmountInCents: 20000 }]);
    expect(mapped.pricing.addOnTotalInCents).toBe(6000 + 2 * 5000 + 20000);
    expect(mapped.pricing.totalDueInCents).toBe(50000 + 6000 + 2 * 5000 + 20000);
    expect(mapped.addOnsEndAt).toBe('2026-07-01');
    expect(mapped.cancellableAddOns).toEqual({
      users: [
        { userId: 1, name: 'Ana', email: 'ana@example.com', role: 'ADMIN', cancelAtPeriodEnd: false },
        { userId: 2, name: 'Ben', email: 'ben@example.com', role: 'USER', cancelAtPeriodEnd: true },
        { userId: 3, name: 'Cy', email: 'cy@example.com', role: 'USER', cancelAtPeriodEnd: false },
      ],
      units: [
        { unitId: 4, name: 'Cebu', type: CompanyUnitType.BRANCH, cancelAtPeriodEnd: true },
        { unitId: 5, name: 'Mall Kiosk', type: CompanyUnitType.SATELLITE, cancelAtPeriodEnd: false },
      ],
      modules: [
        { grantId: 70, name: 'Reporting', billingAmountInCents: 20000, cancelAtPeriodEnd: false },
        { grantId: 71, name: 'Payroll', billingAmountInCents: 30000, cancelAtPeriodEnd: true },
      ],
    });
  });

  it('maps paid manual renewal invoices and payment attempts with GCash provider details and updated 1-year period', () => {
    const rawWebhookPayload = {
      data: {
        id: 'evt_95hxZJTa7AKN8hsq1V3SzMDk',
        type: 'event',
        attributes: {
          data: {
            id: 'cs_1b1976dcbf4c5a5a00e5c7dd',
            type: 'checkout_session',
            attributes: {
              payment_method_used: 'gcash',
              reference_number: 'GBN-1',
              payments: [
                {
                  id: 'pay_uafkxuwFBFS53vS4J5igritS',
                  type: 'payment',
                  attributes: {
                    amount: 499900,
                    status: 'paid',
                    payment_intent_id: 'pi_3mg1ThgdCuNKAaU2HAvzNLXo',
                    source: {
                      id: 'src_Pua8nFEQzDoWuP5xessMKaDB',
                      type: 'gcash',
                    },
                  },
                },
              ],
            },
          },
        },
      },
    };

    const mapped = mapWorkspaceBillingCompanySubscription(
      {
        id: 1,
        name: 'Jisun Corporation',
        baseCurrencyCode: 'PHP',
        isActive: true,
        status: CompanyStatus.ACTIVE,
        createdAt: new Date('2026-10-31T00:00:00.000Z'),
        _count: { units: 0, memberships: 2 },
        createdByUser: null,
        billingPaymentMethods: [],
        billingPaymentAttempts: [
          {
            id: 1,
            subscriptionInvoiceId: 1,
            companyId: 1,
            billingMode: BillingMode.MANUAL,
            billingProvider: BillingProvider.PAYMONGO,
            status: BillingPaymentAttemptStatus.PAID,
            amountInCents: 499900,
            currency: 'PHP',
            externalCheckoutSessionId: 'cs_1b1976dcbf4c5a5a00e5c7dd',
            externalPaymentIntentId: 'pi_3mg1ThgdCuNKAaU2HAvzNLXo',
            externalPaymentId: 'pay_uafkxuwFBFS53vS4J5igritS',
            paymentMethodType: null,
            confirmedAt: new Date('2026-11-16T01:20:02.034Z'),
            createdAt: new Date('2026-11-11T07:38:50.966Z'),
            rawProviderPayload: rawWebhookPayload,
            subscriptionInvoice: null,
          },
        ],
        subscriptions: [
          {
            id: 1,
            status: SubscriptionStatus.ACTIVE,
            billingCycle: BillingCycle.YEARLY,
            billingMode: BillingMode.MANUAL,
            externalPaymentMethodId: null,
            cancelAtPeriodEnd: false,
            startsAt: new Date('2026-10-31T00:00:00.000Z'),
            currentPeriodStartAt: new Date('2026-11-11T07:38:50.964Z'),
            nextBillingAt: new Date('2027-11-11T07:38:50.964Z'),
            endsAt: new Date('2027-11-11T07:38:50.964Z'),
            trialEndsAt: null,
            plan: {
              id: 2,
              code: 'ACCOUNT_AND_INVENTORY_TRIAL',
              name: 'Accounting and Inventory (Free Trial)',
              currency: 'PHP',
              prices: [{ billingCycle: BillingCycle.YEARLY, priceInCents: 499900, compareAtInCents: null }],
              usageRules: [],
              discountTiers: [],
            },
            planPrice: { billingCycle: BillingCycle.YEARLY, priceInCents: 499900, compareAtInCents: null },
            paymentMethods: [],
            invoices: [
              {
                id: 1,
                invoiceNumber: 'GBN-INV-1',
                externalInvoiceId: null,
                externalPaymentIntentId: 'pi_3mg1ThgdCuNKAaU2HAvzNLXo',
                billingProvider: BillingProvider.PAYMONGO,
                status: SubscriptionInvoiceStatus.PAID,
                purpose: BillingPaymentPurpose.RENEWAL,
                billingMode: BillingMode.MANUAL,
                billingReason: 'renewal',
                planCode: 'ACCOUNT_AND_INVENTORY_TRIAL',
                planName: 'Accounting and Inventory (Free Trial)',
                billingCycle: BillingCycle.YEARLY,
                description: 'Accounting and Inventory (Free Trial) Yearly manual payment',
                totalAmountInCents: 499900,
                amountDueInCents: 499900,
                amountPaidInCents: 499900,
                currency: 'PHP',
                issuedAt: new Date('2026-11-11T07:38:50.966Z'),
                dueAt: new Date('2026-11-11T07:38:50.964Z'),
                paidAt: new Date('2026-11-16T01:20:02.034Z'),
                periodStartAt: new Date('2026-11-11T07:38:50.964Z'),
                periodEndAt: new Date('2027-11-11T07:38:50.964Z'),
                rawProviderPayload: rawWebhookPayload,
                paymentAttempts: [],
              },
            ],
          },
        ],
      } as never,
      new Date('2026-11-16T02:00:00.000Z'),
    );

    expect(mapped.subscriptionStartDate).toBe('2026-11-16');
    expect(mapped.subscriptionEndDate).toBe('2027-11-16');
    expect(mapped.outstandingInCents).toBe(0);
    expect(mapped.lastPaymentMethodDisplay).toBe('GCash (Hosted checkout)');
    expect(mapped.invoices).toHaveLength(1);
    expect(mapped.invoices[0]?.invoiceNo).toBe('GBN-INV-1');
    expect(mapped.invoices[0]?.status).toBe('PAID');
    expect(mapped.invoices[0]?.billingPeriodStart).toBe('2026-11-16');
    expect(mapped.invoices[0]?.billingPeriodEnd).toBe('2027-11-16');
    expect(mapped.invoices[0]?.paymentMethodDisplay).toBe('GCash (Hosted checkout)');
    expect(mapped.payments).toHaveLength(1);
    expect(mapped.payments[0]?.paymentReference).toBe('pay_uafkxuwFBFS53vS4J5igritS');
    expect(mapped.payments[0]?.paymentMethodDisplay).toBe('GCash (Hosted checkout)');
    expect(mapped.payments[0]?.status).toBe('PAID');
  });

  it('lists a paid add-on without moving the subscription period', () => {
    const mapped = mapWorkspaceBillingCompanySubscription(
      {
        id: 1,
        name: 'Jisun Corporation',
        baseCurrencyCode: 'PHP',
        isActive: true,
        status: CompanyStatus.ACTIVE,
        createdAt: new Date('2026-10-01T00:00:00.000Z'),
        _count: { units: 0, memberships: 1 },
        createdByUser: null,
        billingPaymentMethods: [],
        billingPaymentAttempts: [],
        subscriptions: [
          {
            id: 1,
            status: SubscriptionStatus.ACTIVE,
            billingCycle: BillingCycle.MONTHLY,
            billingMode: BillingMode.MANUAL,
            externalPaymentMethodId: null,
            cancelAtPeriodEnd: false,
            startsAt: new Date('2026-10-25T00:00:00.000Z'),
            currentPeriodStartAt: new Date('2026-10-25T00:00:00.000Z'),
            nextBillingAt: new Date('2026-11-25T00:00:00.000Z'),
            endsAt: new Date('2026-11-25T00:00:00.000Z'),
            trialEndsAt: null,
            plan: {
              id: 2,
              code: 'PLAN',
              name: 'Plan',
              currency: 'PHP',
              prices: [{ billingCycle: BillingCycle.MONTHLY, priceInCents: 100000, compareAtInCents: null }],
              usageRules: [],
              discountTiers: [],
            },
            planPrice: { billingCycle: BillingCycle.MONTHLY, priceInCents: 100000, compareAtInCents: null },
            paymentMethods: [],
            invoices: [
              {
                id: 9,
                invoiceNumber: 'GBN-INV-9',
                externalInvoiceId: null,
                externalPaymentIntentId: null,
                billingProvider: BillingProvider.PAYMONGO,
                status: SubscriptionInvoiceStatus.PAID,
                purpose: BillingPaymentPurpose.ADDITIONAL_USER,
                billingMode: BillingMode.MANUAL,
                billingReason: 'additional_user',
                planCode: 'PLAN',
                planName: 'Plan',
                billingCycle: BillingCycle.MONTHLY,
                description: 'Additional user (prorated Nov 17 – Nov 25)',
                totalAmountInCents: 2600,
                amountDueInCents: 2600,
                amountPaidInCents: 2600,
                currency: 'PHP',
                issuedAt: new Date('2026-11-17T00:00:00.000Z'),
                dueAt: new Date('2026-11-17T00:00:00.000Z'),
                paidAt: new Date('2026-11-17T00:05:00.000Z'),
                periodStartAt: new Date('2026-11-17T00:00:00.000Z'),
                periodEndAt: new Date('2026-11-25T00:00:00.000Z'),
                rawProviderPayload: null,
                paymentAttempts: [],
              },
            ],
          },
        ],
      } as never,
      new Date('2026-11-17T01:00:00.000Z'),
    );

    expect(mapped.subscriptionEndDate).toBe('2026-11-25');
    expect(mapped.invoices[0]?.category).toBe('ADDITIONAL_USER');
    expect(mapped.invoices[0]?.billingPeriodStart).toBe('2026-11-17');
    expect(mapped.invoices[0]?.billingPeriodEnd).toBe('2026-11-25');
    expect(mapped.payments[0]?.status).toBe('PAID');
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
        billingPaymentAttempts: [],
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
            invoices: [
              {
                id: 1,
                invoiceNumber: 'GBN-INV-1',
                externalInvoiceId: null,
                externalPaymentIntentId: null,
                billingProvider: BillingProvider.PAYMONGO,
                purpose: BillingPaymentPurpose.RENEWAL,
                billingMode: BillingMode.MANUAL,
                billingReason: 'renewal',
                planCode: 'ACC',
                planName: 'Accounting',
                billingCycle: BillingCycle.MONTHLY,
                description: null,
                currency: 'PHP',
                amountDueInCents: 39900,
                amountPaidInCents: 0,
                totalAmountInCents: 39900,
                issuedAt: fixedNow,
                dueAt: fixedNow,
                paidAt: null,
                periodStartAt: fixedNow,
                periodEndAt: fixedNow,
                rawProviderPayload: null,
                status: SubscriptionInvoiceStatus.OPEN,
                paymentAttempts: [],
              },
            ],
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
        billingPaymentAttempts: [],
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
