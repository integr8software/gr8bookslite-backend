import { BadRequestException, ConflictException, ForbiddenException, HttpException } from '@nestjs/common';
import {
  BillingApplicationStatus,
  BillingCycle,
  BillingPaymentAttemptStatus,
  BillingPaymentPurpose,
  SubscriptionPlanScope,
  SubscriptionStatus,
} from '#gr8neo/prisma/core';
import { AppRole } from '../../common/enums/app-role.enum';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { BillingService } from './billing.service';

describe('BillingService', () => {
  function createService(prismaOverrides: Record<string, unknown> = {}, paymongo: Record<string, unknown> = {}, applier: Record<string, unknown> = {}) {
    const prisma = {
      subscriptionPlan: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      ...prismaOverrides,
    };
    const cacheManager = {
      wrap: jest.fn(async (_key: string, factory: () => Promise<unknown>) => factory()),
    };
    const authMailService = { sendAddOnPurchased: jest.fn().mockResolvedValue(undefined) };
    const service = new BillingService(
      { persistence: prisma as never } as never,
      paymongo as never,
      applier as never,
      { get: jest.fn((key: string) => (key === 'FRONTEND_URL' ? 'https://app.example.com' : undefined)) } as never,
      cacheManager as never,
      authMailService as never,
    );

    return { authMailService, cacheManager, prisma, service };
  }

  describe('add-on purchased email', () => {
    const owner = { id: 2, name: 'Olive', email: 'olive@example.com' };
    const admin = { id: 7, name: 'Ana', email: 'ana@example.com' };

    function arrange(actor: typeof owner) {
      const findAttempts = jest.fn().mockResolvedValue([
        {
          amountInCents: 9276,
          currency: 'PHP',
          subscriptionInvoice: { id: 1, invoiceNumber: 'GBN-INV-1', description: 'Additional user (prorated Dec 22 – Jan 5)' },
          company: { id: 1, name: 'League Of Jisun', createdByUser: owner },
        },
      ]);

      return {
        ...createService({ user: { findUnique: jest.fn().mockResolvedValue(actor) }, billingPaymentAttempt: { findMany: findAttempts } }),
        findAttempts,
      };
    }

    it('emails the company owner and the paying admin', async () => {
      const ctx = arrange(admin);

      await ctx.service.notifyAddOnPurchased(7, [1]);

      expect(ctx.findAttempts).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [1] } } }));
      expect(ctx.authMailService.sendAddOnPurchased.mock.calls.map(([email]) => email)).toEqual(['olive@example.com', 'ana@example.com']);
      expect(ctx.authMailService.sendAddOnPurchased).toHaveBeenCalledWith('olive@example.com', {
        recipientName: 'Olive',
        companyName: 'League Of Jisun',
        description: 'Additional user (prorated Dec 22 – Jan 5)',
        addedByName: 'Ana',
        amountInCents: 9276,
        currency: 'PHP',
        invoiceNo: 'GBN-INV-1',
        billingUrl: 'https://app.example.com/workspace/billing-and-subscription/1',
      });
    });

    it('emails the owner once when the owner paid', async () => {
      const ctx = arrange(owner);

      await ctx.service.notifyAddOnPurchased(2, [1]);

      expect(ctx.authMailService.sendAddOnPurchased).toHaveBeenCalledTimes(1);
    });

    it('sends nothing for free add-ons and never throws', async () => {
      const ctx = arrange(admin);
      ctx.authMailService.sendAddOnPurchased.mockRejectedValue(new Error('queue down'));

      await ctx.service.notifyAddOnPurchased(7, []);
      expect(ctx.findAttempts).not.toHaveBeenCalled();
      await expect(ctx.service.notifyAddOnPurchased(7, [1])).resolves.toBeUndefined();
    });
  });

  it('normalizes a plan scope before querying and caches by normalized scope', async () => {
    const { cacheManager, prisma, service } = createService();

    await expect(service.listPlans(' onboarding ')).resolves.toEqual({ plans: [] });

    expect(cacheManager.wrap).toHaveBeenCalledWith('billing:plans:ONBOARDING', expect.any(Function), 10 * 60 * 1000);
    expect(prisma.subscriptionPlan.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          scope: { in: [SubscriptionPlanScope.ONBOARDING, SubscriptionPlanScope.ALL] },
        },
      }),
    );
  });

  it('rejects an unsupported plan scope before accessing the database', async () => {
    const { prisma, service } = createService();

    await expect(service.listPlans('unsupported')).rejects.toThrow(new BadRequestException('Selected plan scope is invalid.'));
    expect(prisma.subscriptionPlan.findMany).not.toHaveBeenCalled();
  });

  it('requires company context and admin membership when subscribing', async () => {
    const { service } = createService();
    const prepareCompanySubscription = jest.spyOn(service, 'prepareCompanySubscription');
    const user = { id: 4, role: AppRole.USER, companyId: 12, membershipRole: 'USER' } as AuthUser;

    await expect(service.subscribeCompany(user, { planCode: 'PRO', billingCycle: BillingCycle.MONTHLY })).rejects.toThrow(ForbiddenException);
    expect(prepareCompanySubscription).not.toHaveBeenCalled();
  });

  it('passes the active company and selected plan to subscription preparation for an admin', async () => {
    const { service } = createService();
    const prepareCompanySubscription = jest.spyOn(service, 'prepareCompanySubscription').mockResolvedValue({} as never);
    const user = { id: 4, role: AppRole.USER, companyId: 12, membershipRole: 'ADMIN' } as AuthUser;

    await service.subscribeCompany(user, { planCode: ' pro ', billingCycle: BillingCycle.YEARLY });

    expect(prepareCompanySubscription).toHaveBeenCalledWith({
      companyId: 12,
      ownerUserId: 4,
      planCode: ' pro ',
      billingCycle: BillingCycle.YEARLY,
    });
  });

  it('matches manual payment purposes to their plan scopes', () => {
    const { service } = createService();
    const assertPurposeMatchesScope = (purpose: BillingPaymentPurpose, scope: SubscriptionPlanScope) =>
      service['assertManualPurposeMatchesPlanScope'](purpose, scope);

    expect(() => assertPurposeMatchesScope(BillingPaymentPurpose.ONBOARDING, SubscriptionPlanScope.ADDITIONAL_COMPANY)).toThrow(
      new BadRequestException('Selected plan is not available for onboarding.'),
    );
    expect(() => assertPurposeMatchesScope(BillingPaymentPurpose.ADDITIONAL_COMPANY, SubscriptionPlanScope.ONBOARDING)).toThrow(
      new BadRequestException('Selected plan is not available for additional companies.'),
    );
    expect(() => assertPurposeMatchesScope(BillingPaymentPurpose.ONBOARDING, SubscriptionPlanScope.ONBOARDING)).not.toThrow();
    expect(() => assertPurposeMatchesScope(BillingPaymentPurpose.ONBOARDING, SubscriptionPlanScope.ALL)).not.toThrow();
    expect(() => assertPurposeMatchesScope(BillingPaymentPurpose.ADDITIONAL_COMPANY, SubscriptionPlanScope.ALL)).not.toThrow();
  });
  describe('add-on payments', () => {
    const now = new Date('2026-11-17T00:00:00Z');
    const subscription = (overrides: Record<string, unknown> = {}) => ({
      id: 9,
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      startsAt: new Date('2026-01-25T00:00:00Z'),
      currentPeriodStartAt: new Date('2026-10-25T00:00:00Z'),
      nextBillingAt: new Date('2026-11-25T00:00:00Z'),
      endsAt: new Date('2026-11-25T00:00:00Z'),
      plan: {
        currency: 'PHP',
        prices: [],
        usageRules: [{ metric: 'USER', freeCount: 3, unitPriceInCents: 31000 }],
        discountTiers: [],
      },
      ...overrides,
    });
    // Active usage add-ons priced like the plan rules, so purchases are allowed.
    const usageAddOn = (usageMetric: string, priceInCents: number, isActive = true) => ({
      usageMetric,
      isActive,
      prices: [{ billingCycle: BillingCycle.MONTHLY, priceInCents }],
    });
    const activeUsageAddOns = [usageAddOn('USER', 31000), usageAddOn('BRANCH', 62000)];
    const addOnPrisma = (sub: unknown, memberCount: number) => ({
      companySubscription: { findFirst: jest.fn().mockResolvedValue(sub) },
      company: { findUnique: jest.fn().mockResolvedValue({ id: 20, createdByUserId: 1 }) },
      membership: { count: jest.fn().mockResolvedValue(memberCount) },
      companyUnit: { count: jest.fn().mockResolvedValue(0) },
      addOn: { findMany: jest.fn().mockResolvedValue(activeUsageAddOns) },
      billingPaymentAttempt: { findUnique: jest.fn() },
      billingPaymentMethod: { findUnique: jest.fn().mockResolvedValue({ brand: 'visa', last4: '4242' }) },
    });

    it('quotes the prorated seat price up to the next billing date', async () => {
      const { service } = createService(addOnPrisma(subscription(), 3));

      const { quote } = await service.resolveAddOnQuote(20, BillingPaymentPurpose.ADDITIONAL_USER, now);

      expect(quote).toMatchObject({ requiresPayment: true, amountInCents: 8000, daysRemaining: 8, daysInPeriod: 31, billingCycle: BillingCycle.MONTHLY });
    });

    it('charges within the plan free count too, and reports the saved card for AUTO companies', async () => {
      const { service } = createService(addOnPrisma(subscription({ billingMode: 'AUTO', externalPaymentMethodId: 'pm_1' }), 2));

      const { quote, payment } = await service.resolveAddOnQuote(20, BillingPaymentPurpose.ADDITIONAL_USER, now);

      expect(quote).toMatchObject({ requiresPayment: true, amountInCents: 8000 });
      expect(payment).toEqual({ billingMode: 'AUTO', paymentMethod: { brand: 'visa', last4: '4242' } });
    });

    it('prices a satellite with the shared Branch add-on and counts it with branches', async () => {
      const sub = subscription({
        plan: { currency: 'PHP', prices: [], usageRules: [{ metric: 'BRANCH', freeCount: 1, unitPriceInCents: 62000 }], discountTiers: [] },
      });
      const prisma = addOnPrisma(sub, 0);
      const { quote } = await createService(prisma).service.resolveAddOnQuote(20, BillingPaymentPurpose.ADDITIONAL_SATELLITE, now);

      // 8 of 31 days remain.
      expect(quote).toMatchObject({ requiresPayment: true, fullCycleAmountInCents: 62000, amountInCents: 16000 });
      expect(prisma.companyUnit.count).toHaveBeenCalledWith({ where: expect.objectContaining({ type: { in: ['BRANCH', 'SATELLITE'] } }) });
    });

    it('blocks purchases while the usage add-on is inactive, before any payment check', async () => {
      const prisma = {
        ...addOnPrisma(subscription(), 3),
        addOn: { findMany: jest.fn().mockResolvedValue([usageAddOn('USER', 31000, false), usageAddOn('BRANCH', 62000)]) },
      };
      const { service } = createService(prisma);

      await expect(
        service.requireAddOnPayment({ id: 7 } as AuthUser, { companyId: 20, purpose: BillingPaymentPurpose.ADDITIONAL_USER }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.resolveAddOnQuote(20, BillingPaymentPurpose.ADDITIONAL_SATELLITE, now)).resolves.toBeDefined();
      await expect(service.getUsageAddOnAvailability()).resolves.toEqual({ branch: true, user: false });
    });

    it('does not charge without a usable subscription', async () => {
      const expired = createService(addOnPrisma(subscription({ status: SubscriptionStatus.EXPIRED }), 9));
      const none = createService(addOnPrisma(null, 9));

      for (const { service } of [expired, none]) {
        const { quote } = await service.resolveAddOnQuote(20, BillingPaymentPurpose.ADDITIONAL_USER, now);
        expect(quote.requiresPayment).toBe(false);
      }
    });

    it('offers an earlier unused payment instead of charging again, and says why nothing is charged', async () => {
      const prisma = {
        ...addOnPrisma(
          subscription({ startsAt: new Date('2026-01-01'), currentPeriodStartAt: new Date('2026-01-01'), nextBillingAt: new Date('2099-01-01') }),
          3,
        ),
        billingPaymentAttempt: {
          findUnique: jest.fn(),
          findMany: jest.fn().mockResolvedValue([
            { id: 8, metadata: { addon_purpose: 'ADDITIONAL_USER', addon_consumed_at: '2026-11-16T00:00:00Z' } },
            { id: 7, metadata: { addon_purpose: 'ADDITIONAL_USER' } },
          ]),
        },
      };
      const { service } = createService(prisma);
      jest.spyOn(service as never, 'assertCanManageCompanyBilling').mockResolvedValue(undefined as never);
      const dto = { companyId: 20, purpose: BillingPaymentPurpose.ADDITIONAL_USER };

      await expect(service.getAddOnQuote({ id: 7 } as AuthUser, dto)).resolves.toMatchObject({
        requiresPayment: true,
        noChargeReason: null,
        unusedPaymentAttemptId: 7,
      });

      const none = createService(addOnPrisma(null, 3));
      jest.spyOn(none.service as never, 'assertCanManageCompanyBilling').mockResolvedValue(undefined as never);
      await expect(none.service.getAddOnQuote({ id: 7 } as AuthUser, dto)).resolves.toMatchObject({
        requiresPayment: false,
        noChargeReason: 'NO_ACTIVE_SUBSCRIPTION',
        unusedPaymentAttemptId: null,
      });
    });

    it('returns 402 when a charge is due and no payment attempt is supplied', async () => {
      const { service } = createService(addOnPrisma(subscription({ nextBillingAt: new Date('2099-01-01') }), 3));

      await expect(
        service.requireAddOnPayment({ id: 7 } as AuthUser, { companyId: 20, purpose: BillingPaymentPurpose.ADDITIONAL_USER }),
      ).rejects.toBeInstanceOf(HttpException);
    });

    it('accepts a paid attempt for the same company and purpose, and rejects a used or foreign one', async () => {
      const paid = {
        ownerUserId: 7,
        companyId: 20,
        purpose: BillingPaymentPurpose.ADDITIONAL_USER,
        status: BillingPaymentAttemptStatus.PAID,
        applicationStatus: BillingApplicationStatus.APPLIED,
        metadata: {},
      };
      const prisma = addOnPrisma(subscription({ nextBillingAt: new Date('2099-01-01') }), 3);
      const { service } = createService(prisma);
      const input = { companyId: 20, purpose: BillingPaymentPurpose.ADDITIONAL_USER, paymentAttemptId: 5 };

      prisma.billingPaymentAttempt.findUnique.mockResolvedValue(paid);
      await expect(service.requireAddOnPayment({ id: 7 } as AuthUser, input)).resolves.toBe(5);

      prisma.billingPaymentAttempt.findUnique.mockResolvedValue({ ...paid, metadata: { addon_consumed_at: '2026-11-17T00:00:00Z' } });
      await expect(service.requireAddOnPayment({ id: 7 } as AuthUser, input)).rejects.toBeInstanceOf(ConflictException);

      prisma.billingPaymentAttempt.findUnique.mockResolvedValue({ ...paid, companyId: 21 });
      await expect(service.requireAddOnPayment({ id: 7 } as AuthUser, input)).rejects.toBeInstanceOf(BadRequestException);
    });

    describe('AUTO renewal add-ons', () => {
      const periodStartAt = new Date('2026-12-01T00:00:00Z');
      const setup = (options: { billingMode?: string; alreadyBilled?: boolean; extrasInCents?: number; attach?: unknown } = {}) => {
        const prisma = {
          companySubscription: {
            findUnique: jest.fn().mockResolvedValue({
              id: 9,
              companyId: 20,
              subscriptionPlanId: 1,
              billingCycle: BillingCycle.YEARLY,
              billingMode: options.billingMode ?? 'AUTO',
              externalPaymentMethodId: 'pm_1',
              nextBillingAt: null,
              company: { id: 20, createdByUserId: 7 },
              plan: { id: 1, code: 'P', name: 'Plan', currency: 'PHP', prices: [{ id: 2, billingCycle: BillingCycle.YEARLY }] },
            }),
          },
          subscriptionInvoice: { findFirst: jest.fn().mockResolvedValue(options.alreadyBilled ? { id: 3 } : null) },
          billingPaymentAttempt: {
            update: jest.fn().mockResolvedValue({}),
            findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 5, subscriptionInvoiceId: 1, amountInCents: 120000 }),
          },
          $transaction: jest.fn(async (fn: (tx: unknown) => unknown) =>
            fn({ subscriptionInvoice: { update: jest.fn() }, billingPaymentAttempt: { update: jest.fn() } }),
          ),
        };
        const paymongo = {
          createPaymentIntent: jest.fn().mockResolvedValue({ data: { id: 'pi_1' } }),
          attachPaymentIntent: jest.fn().mockResolvedValue(options.attach ?? { data: { attributes: { status: 'succeeded', payments: [] } } }),
        };
        const applier = { applyPaidAttempt: jest.fn().mockResolvedValue({ applied: true }) };
        const { service } = createService(prisma, paymongo, applier);
        const internals = service as unknown as Record<string, jest.Mock>;
        internals.calculateRenewalAddOnsInCents = jest.fn().mockResolvedValue(options.extrasInCents ?? 120000);
        internals.ensureManualSubscriptionInvoice = jest.fn().mockResolvedValue({ id: 1, currency: 'PHP' });
        internals.createManualPaymentAttempt = jest.fn().mockResolvedValue({ id: 5 });

        return { service, paymongo, applier, internals };
      };

      it('charges the saved card for the extras once per renewal period', async () => {
        const { service, paymongo, applier, internals } = setup();

        await expect(service.chargeRenewalAddOns(9, { periodStartAt, periodEndAt: null })).resolves.toEqual({ status: 'PAID', paymentAttemptId: 5 });
        expect(paymongo.createPaymentIntent).toHaveBeenCalledWith(expect.objectContaining({ amountInCents: 120000 }));
        expect(paymongo.attachPaymentIntent).toHaveBeenCalledWith('pi_1', 'pm_1');
        expect(internals.ensureManualSubscriptionInvoice).toHaveBeenCalledWith(
          expect.objectContaining({
            purpose: BillingPaymentPurpose.RENEWAL_ADDON,
            periodStart: periodStartAt,
            amountInCents: 120000,
            reuseOpenInvoice: false,
          }),
        );
        expect(applier.applyPaidAttempt).toHaveBeenCalledWith(5);
      });

      it.each([
        ['MANUAL billing', { billingMode: 'MANUAL' }],
        ['an already billed period', { alreadyBilled: true }],
        ['no extras', { extrasInCents: 0 }],
      ])('skips %s', async (_label, options) => {
        const { service, paymongo } = setup(options);

        await expect(service.chargeRenewalAddOns(9, { periodStartAt, periodEndAt: null })).resolves.toEqual({ status: 'SKIPPED' });
        expect(paymongo.createPaymentIntent).not.toHaveBeenCalled();
      });

      it('marks the attempt FAILED when the card needs 3-D Secure off-session', async () => {
        const { service } = setup({ attach: { data: { attributes: { status: 'awaiting_next_action' } } } });

        await expect(service.chargeRenewalAddOns(9, { periodStartAt, periodEndAt: null })).resolves.toEqual({ status: 'FAILED', paymentAttemptId: 5 });
      });
    });

    it('leaves add-ons scheduled for cancellation out of the renewal amount but keeps them in purchase proration counts', async () => {
      const prisma = {
        ...addOnPrisma(subscription(), 4),
        subscriptionPlan: {
          findUnique: jest.fn().mockResolvedValue({ usageRules: [{ metric: 'USER', freeCount: 3, unitPriceInCents: 31000 }], discountTiers: [] }),
        },
        companySubscriptionAddOn: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const { service } = createService(prisma);
      const calculate = (service as unknown as { calculateRenewalAddOnsInCents: (input: unknown) => Promise<number> }).calculateRenewalAddOnsInCents.bind(
        service,
      );

      await expect(calculate({ companyId: 20, subscriptionId: 9, planId: 1, billingCycle: BillingCycle.MONTHLY })).resolves.toBe(31000);

      expect(prisma.membership.count).toHaveBeenCalledWith({
        where: { companyId: 20, status: { not: 'REMOVED' }, userId: { not: 1 }, cancelAtPeriodEnd: false },
      });
      expect(prisma.companyUnit.count).toHaveBeenCalledWith({ where: expect.objectContaining({ companyId: 20, isActive: true, cancelAtPeriodEnd: false }) });
      expect(prisma.companySubscriptionAddOn.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { companySubscriptionId: 9, status: 'ACTIVE', cancelAtPeriodEnd: false } }),
      );

      prisma.membership.count.mockClear();
      await service.resolveAddOnQuote(20, BillingPaymentPurpose.ADDITIONAL_USER, now);
      expect(prisma.membership.count).toHaveBeenCalledWith({ where: { companyId: 20, status: { not: 'REMOVED' }, userId: { not: 1 } } });
    });

    it('never bills the company owner as a user', async () => {
      // Owner 1 plus three members; the plan includes 3 users, so nothing extra is due.
      const memberUserIds = [1, 2, 3, 4];
      const prisma = {
        ...addOnPrisma(subscription(), 0),
        company: { findUnique: jest.fn().mockResolvedValue({ createdByUserId: 1 }) },
        membership: {
          count: jest.fn(async ({ where }: { where: { userId?: { not: number } } }) => memberUserIds.filter((id) => id !== where.userId?.not).length),
        },
        subscriptionPlan: {
          findUnique: jest.fn().mockResolvedValue({ usageRules: [{ metric: 'USER', freeCount: 3, unitPriceInCents: 31000 }], discountTiers: [] }),
        },
        companySubscriptionAddOn: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const { service } = createService(prisma);
      const calculate = (service as unknown as { calculateRenewalAddOnsInCents: (input: unknown) => Promise<number> }).calculateRenewalAddOnsInCents.bind(
        service,
      );

      await expect(calculate({ companyId: 20, subscriptionId: 9, planId: 1, billingCycle: BillingCycle.MONTHLY })).resolves.toBe(0);
    });

    it('pays the open renewal add-on invoice through checkout without creating a new invoice', async () => {
      const openInvoice = {
        id: 31,
        companySubscriptionId: 9,
        subscriptionPlanId: 1,
        subscriptionPlanPriceId: 2,
        billingCycle: BillingCycle.YEARLY,
        currency: 'PHP',
        totalAmountInCents: 200000,
        description: 'Plan Yearly add-ons',
      };
      const prisma = {
        subscriptionInvoice: { findFirst: jest.fn().mockResolvedValue(openInvoice) },
        company: { findUnique: jest.fn().mockResolvedValue({ id: 20 }) },
        subscriptionPlan: { findUnique: jest.fn().mockResolvedValue({ id: 1, code: 'P', name: 'Plan', currency: 'PHP' }) },
        subscriptionPlanPrice: { findUnique: jest.fn().mockResolvedValue({ id: 2, intervalCount: 1, intervalUnit: 'YEAR' }) },
        billingPaymentAttempt: { update: jest.fn().mockResolvedValue({}) },
      };
      const paymongo = {
        createCheckoutSession: jest.fn().mockResolvedValue({ data: { id: 'cs_1', attributes: { checkout_url: 'https://checkout.example' } } }),
      };
      const { service } = createService(prisma, paymongo);
      const internals = service as unknown as Record<string, jest.Mock>;
      internals.assertCanManageCompanyBilling = jest.fn().mockResolvedValue(undefined);
      internals.ensureManualSubscriptionInvoice = jest.fn();
      internals.ensureManualCompanySubscription = jest.fn();
      internals.findReusableManualCheckoutAttempt = jest.fn().mockResolvedValue(null);
      internals.createManualPaymentAttempt = jest.fn().mockResolvedValue({ id: 5, amountInCents: 200000, currency: 'PHP' });

      await expect(
        service.createManualCheckoutSession({ id: 7 } as AuthUser, {
          companyId: 20,
          purpose: BillingPaymentPurpose.RENEWAL_ADDON,
          successUrl: 'http://localhost:3001/ok',
          cancelUrl: 'http://localhost:3001/cancel',
        }),
      ).resolves.toMatchObject({ checkoutUrl: 'https://checkout.example' });
      expect(internals.ensureManualSubscriptionInvoice).not.toHaveBeenCalled();
      expect(internals.ensureManualCompanySubscription).not.toHaveBeenCalled();
      expect(internals.createManualPaymentAttempt).toHaveBeenCalledWith(
        expect.objectContaining({ invoiceId: 31, amountInCents: 200000, purpose: BillingPaymentPurpose.RENEWAL_ADDON }),
      );
    });

    describe('saved-card charge', () => {
      const periodEnd = new Date('2026-11-25T00:00:00Z');
      const setup = (attachResult: unknown | Error) => {
        const prisma = {
          ...addOnPrisma(null, 0),
          billingPaymentAttempt: {
            update: jest.fn().mockResolvedValue({}),
            findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 5, subscriptionInvoiceId: 1, amountInCents: 8000 }),
          },
          $transaction: jest.fn(async (fn: (tx: unknown) => unknown) =>
            fn({ subscriptionInvoice: { update: jest.fn() }, billingPaymentAttempt: { update: jest.fn() } }),
          ),
        };
        const paymongo = {
          createPaymentIntent: jest.fn().mockResolvedValue({ data: { id: 'pi_1' } }),
          attachPaymentIntent: jest.fn(),
        };
        if (attachResult instanceof Error) paymongo.attachPaymentIntent.mockRejectedValue(attachResult);
        else paymongo.attachPaymentIntent.mockResolvedValue(attachResult);
        const applier = { applyPaidAttempt: jest.fn().mockResolvedValue({ applied: true }) };
        const { service } = createService(prisma, paymongo, applier);
        const internals = service as unknown as Record<string, jest.Mock>;
        internals.resolveAddOnCheckoutContext = jest.fn().mockResolvedValue({
          company: { id: 20 },
          plan: { id: 1, code: 'P', name: 'Plan', currency: 'PHP' },
          planPrice: { id: 2 },
          subscription: { id: 9, billingMode: 'AUTO', externalPaymentMethodId: 'pm_1' },
          billingCycle: BillingCycle.MONTHLY,
          quote: { amountInCents: 8000, periodEnd },
        });
        internals.ensureManualSubscriptionInvoice = jest.fn().mockResolvedValue({ id: 1, currency: 'PHP' });
        internals.createManualPaymentAttempt = jest.fn().mockResolvedValue({ id: 5, amountInCents: 8000, currency: 'PHP' });
        const charge = () =>
          service.chargeAddOnWithSavedCard({ id: 7 } as AuthUser, {
            companyId: 20,
            purpose: BillingPaymentPurpose.ADDITIONAL_USER,
            returnUrl: 'http://localhost:3001/billing/payment/success',
          });

        return { charge, paymongo, applier, prisma };
      };

      it('returns PAID and applies the attempt when the card succeeds', async () => {
        const { charge, paymongo, applier } = setup({ data: { attributes: { status: 'succeeded', payments: [{ id: 'pay_1' }] } } });

        await expect(charge()).resolves.toEqual({ status: 'PAID', paymentAttemptId: 5 });
        expect(paymongo.attachPaymentIntent).toHaveBeenCalledWith('pi_1', 'pm_1', expect.stringContaining('paymentAttemptId=5'));
        expect(applier.applyPaidAttempt).toHaveBeenCalledWith(5);
      });

      it('returns the 3-D Secure redirect URL', async () => {
        const { charge } = setup({ data: { attributes: { status: 'awaiting_next_action', next_action: { redirect: { url: 'https://3ds.example' } } } } });

        await expect(charge()).resolves.toEqual({ status: 'REDIRECT', paymentAttemptId: 5, redirectUrl: 'https://3ds.example' });
      });

      it('returns FAILED and marks the attempt failed when the charge is rejected', async () => {
        const { charge, prisma } = setup(new Error('declined'));

        await expect(charge()).resolves.toMatchObject({ status: 'FAILED', paymentAttemptId: 5 });
        expect(prisma.billingPaymentAttempt.update).toHaveBeenLastCalledWith(
          expect.objectContaining({ data: expect.objectContaining({ status: BillingPaymentAttemptStatus.FAILED }) }),
        );
      });
    });

    it('records a free add-on as a paid zero-amount invoice on the latest subscription', async () => {
      const tx = {
        companySubscription: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ id: 9, subscriptionPlanId: 3, billingCycle: BillingCycle.MONTHLY, plan: { code: 'P', name: 'Plan', currency: 'PHP' } }),
        },
        subscriptionInvoice: { create: jest.fn().mockResolvedValue({ id: 55 }), update: jest.fn().mockResolvedValue({}) },
      };
      const { service } = createService();

      await service.recordFreeAddOn(tx as never, { companyId: 20, ownerUserId: 7, purpose: BillingPaymentPurpose.ADDITIONAL_USER, itemName: 'Ana' });

      expect(tx.subscriptionInvoice.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          companyId: 20,
          companySubscriptionId: 9,
          ownerUserId: 7,
          purpose: BillingPaymentPurpose.ADDITIONAL_USER,
          status: 'PAID',
          description: 'Additional user: Ana (no charge)',
          totalAmountInCents: 0,
          amountPaidInCents: 0,
          paidAt: expect.any(Date),
        }),
      });
      expect(tx.subscriptionInvoice.update).toHaveBeenCalledWith({ where: { id: 55 }, data: { invoiceNumber: 'GBN-INV-55' } });
    });

    it('skips the free add-on record when the company never had a subscription', async () => {
      const tx = { companySubscription: { findFirst: jest.fn().mockResolvedValue(null) }, subscriptionInvoice: { create: jest.fn() } };

      await createService().service.recordFreeAddOn(tx as never, {
        companyId: 20,
        ownerUserId: 7,
        purpose: BillingPaymentPurpose.ADDITIONAL_BRANCH,
        itemName: 'Cebu',
      });

      expect(tx.subscriptionInvoice.create).not.toHaveBeenCalled();
    });

    it('refuses to claim an attempt that was already consumed', async () => {
      const { service } = createService();

      await expect(service.claimAddOnPaymentAttempt({ $executeRaw: jest.fn().mockResolvedValue(0) } as never, 5)).rejects.toBeInstanceOf(ConflictException);
      await expect(service.claimAddOnPaymentAttempt({ $executeRaw: jest.fn().mockResolvedValue(1) } as never, 5)).resolves.toBeUndefined();
    });
  });
});
