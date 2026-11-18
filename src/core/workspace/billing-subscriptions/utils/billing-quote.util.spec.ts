import { BillingCycle, Prisma, SubscriptionUsageMetric } from '#gr8neo/prisma/core';
import {
  calculateMetricAddOnQuote,
  calculateModuleAddOns,
  calculateProratedAddOnCharge,
  getBillingCycleMonthMultiplier,
  getDiscountPercentForUnitCount,
  resolveAddOnPriceForCycle,
  resolveUsageUnitCyclePriceInCents,
} from './billing-quote.util';

describe('billing-quote.util', () => {
  describe('getBillingCycleMonthMultiplier', () => {
    it.each([
      [BillingCycle.MONTHLY, 1],
      [BillingCycle.QUARTERLY, 3],
      [BillingCycle.YEARLY, 12],
    ])('returns %i for %s', (cycle, expected) => {
      expect(getBillingCycleMonthMultiplier(cycle)).toBe(expected);
    });
  });

  describe('module add-ons', () => {
    const prices = [
      { billingCycle: BillingCycle.MONTHLY, priceInCents: 100000 },
      { billingCycle: BillingCycle.YEARLY, priceInCents: 1000000 },
    ];

    it('uses the exact cycle price and scales monthly for cycles without a catalog price', () => {
      expect(resolveAddOnPriceForCycle(prices, BillingCycle.YEARLY)).toBe(1000000);
      expect(resolveAddOnPriceForCycle(prices, BillingCycle.QUARTERLY)).toBe(300000);
      expect(resolveAddOnPriceForCycle([], BillingCycle.MONTHLY)).toBe(0);
    });

    it('keeps the granted snapshot while the cycle is unchanged and re-prices when the cycle changes', () => {
      const grant = { addOnId: 1, billingCycle: BillingCycle.MONTHLY, priceInCents: 90000, addOn: { name: 'Reports', prices } };

      expect(calculateModuleAddOns([grant], BillingCycle.MONTHLY)).toEqual([{ addOnId: 1, name: 'Reports', billingAmountInCents: 90000 }]);
      expect(calculateModuleAddOns([grant], BillingCycle.YEARLY)[0].billingAmountInCents).toBe(1000000);
    });
  });

  describe('usage add-on prices from Super Admin Add-Ons', () => {
    const usageRules = [{ metric: SubscriptionUsageMetric.USER, freeCount: 2, unitPriceInCents: 5000 }];
    const userAddOn = {
      usageMetric: SubscriptionUsageMetric.USER,
      isActive: true,
      prices: [
        { billingCycle: BillingCycle.MONTHLY, priceInCents: 8000 },
        { billingCycle: BillingCycle.YEARLY, priceInCents: 80000 },
      ],
    };

    it('uses the active add-on cycle price, else the plan monthly price x cycle', () => {
      const input = { metric: SubscriptionUsageMetric.USER, usageRules };
      expect(resolveUsageUnitCyclePriceInCents({ ...input, billingCycle: BillingCycle.YEARLY, usageAddOns: [userAddOn] })).toBe(80000);
      expect(resolveUsageUnitCyclePriceInCents({ ...input, billingCycle: BillingCycle.YEARLY, usageAddOns: [{ ...userAddOn, isActive: false }] })).toBe(60000);
      expect(resolveUsageUnitCyclePriceInCents({ ...input, billingCycle: BillingCycle.MONTHLY })).toBe(5000);
    });

    it('prices renewal extras and the prorated charge with the yearly add-on price', () => {
      const quote = calculateMetricAddOnQuote({
        metric: SubscriptionUsageMetric.USER,
        actualCount: 4,
        billingCycle: BillingCycle.YEARLY,
        usageRules,
        discountTiers: [],
        usageAddOns: [userAddOn],
      });
      expect(quote.billingAmountInCents).toBe(160000);

      const charge = calculateProratedAddOnCharge({
        metric: SubscriptionUsageMetric.USER,
        currentCount: 4,
        billingCycle: BillingCycle.YEARLY,
        usageRules,
        discountTiers: [],
        usageAddOns: [userAddOn],
        periodStart: new Date('2026-01-01T00:00:00.000Z'),
        periodEnd: new Date('2027-01-01T00:00:00.000Z'),
        now: new Date('2026-07-02T12:00:00.000Z'),
      });
      expect(charge.fullCycleAmountInCents).toBe(80000);
      // 182.5 of 365 days remain.
      expect(charge.amountInCents).toBe(40000);
    });
  });

  describe('getDiscountPercentForUnitCount', () => {
    const tiers = [
      { metric: SubscriptionUsageMetric.BRANCH, thresholdCount: 3, discountPercent: new Prisma.Decimal(10) },
      { metric: SubscriptionUsageMetric.BRANCH, thresholdCount: 6, discountPercent: new Prisma.Decimal(25) },
      { metric: SubscriptionUsageMetric.USER, thresholdCount: 5, discountPercent: 15 },
    ];

    it('returns 0 when count is below all thresholds', () => {
      expect(
        getDiscountPercentForUnitCount({
          count: 2,
          metric: SubscriptionUsageMetric.BRANCH,
          discountTiers: tiers,
        }),
      ).toBe(0);
    });

    it('returns highest matching tier discount percent for metric', () => {
      expect(
        getDiscountPercentForUnitCount({
          count: 4,
          metric: SubscriptionUsageMetric.BRANCH,
          discountTiers: tiers,
        }),
      ).toBe(10);

      expect(
        getDiscountPercentForUnitCount({
          count: 8,
          metric: SubscriptionUsageMetric.BRANCH,
          discountTiers: tiers,
        }),
      ).toBe(25);
    });
  });

  describe('calculateMetricAddOnQuote', () => {
    const usageRules = [
      { metric: SubscriptionUsageMetric.BRANCH, freeCount: 1, unitPriceInCents: 6000 },
      { metric: SubscriptionUsageMetric.USER, freeCount: 3, unitPriceInCents: 10000 },
    ];

    const discountTiers = [{ metric: SubscriptionUsageMetric.BRANCH, thresholdCount: 4, discountPercent: new Prisma.Decimal(20) }];

    it('returns zero charges when actualCount does not exceed included freeCount', () => {
      const quote = calculateMetricAddOnQuote({
        metric: SubscriptionUsageMetric.USER,
        actualCount: 3,
        billingCycle: BillingCycle.MONTHLY,
        usageRules,
        discountTiers,
      });

      expect(quote.extraCount).toBe(0);
      expect(quote.grossBillingAmountInCents).toBe(0);
      expect(quote.billingAmountInCents).toBe(0);
      expect(quote.reductionAmountInCents).toBe(0);
      expect(quote.reductionPercent).toBe(0);
    });

    it('applies marginal volume discount tiers per unit and scales by billing cycle', () => {
      // 1 free branch. Units 2, 3 have 0% discount (6000 each = 12000).
      // Units 4, 5 have 20% discount (4800 each = 9600).
      // Monthly net = 21600, Monthly gross = 4 * 6000 = 24000.
      const monthlyQuote = calculateMetricAddOnQuote({
        metric: SubscriptionUsageMetric.BRANCH,
        actualCount: 5,
        billingCycle: BillingCycle.MONTHLY,
        usageRules,
        discountTiers,
      });

      expect(monthlyQuote.includedCount).toBe(1);
      expect(monthlyQuote.extraCount).toBe(4);
      expect(monthlyQuote.grossMonthlyAmountInCents).toBe(24000);
      expect(monthlyQuote.netMonthlyAmountInCents).toBe(21600);
      expect(monthlyQuote.grossBillingAmountInCents).toBe(24000);
      expect(monthlyQuote.billingAmountInCents).toBe(21600);
      expect(monthlyQuote.reductionAmountInCents).toBe(2400);
      expect(monthlyQuote.reductionPercent).toBe(10);

      const yearlyQuote = calculateMetricAddOnQuote({
        metric: SubscriptionUsageMetric.BRANCH,
        actualCount: 5,
        billingCycle: BillingCycle.YEARLY,
        usageRules,
        discountTiers,
      });

      expect(yearlyQuote.grossBillingAmountInCents).toBe(24000 * 12);
      expect(yearlyQuote.billingAmountInCents).toBe(21600 * 12);
      expect(yearlyQuote.reductionAmountInCents).toBe(2400 * 12);
      expect(yearlyQuote.reductionPercent).toBe(10);
    });
  });
  describe('calculateProratedAddOnCharge', () => {
    const usageRules = [{ metric: SubscriptionUsageMetric.USER, freeCount: 3, unitPriceInCents: 31000 }];
    const base = {
      metric: SubscriptionUsageMetric.USER,
      usageRules,
      discountTiers: [],
      periodStart: new Date('2026-10-25T00:00:00Z'),
      periodEnd: new Date('2026-11-25T00:00:00Z'),
      now: new Date('2026-11-17T00:00:00Z'),
    };

    it('prorates a monthly company to the next billing date (8 of 31 days)', () => {
      const charge = calculateProratedAddOnCharge({ ...base, currentCount: 3, billingCycle: BillingCycle.MONTHLY });

      expect(charge).toMatchObject({ requiresPayment: true, fullCycleAmountInCents: 31000, amountInCents: 8000, daysRemaining: 8, daysInPeriod: 31 });
    });

    it('scales a yearly company by 12 months before prorating', () => {
      const charge = calculateProratedAddOnCharge({
        ...base,
        currentCount: 3,
        billingCycle: BillingCycle.YEARLY,
        periodStart: new Date('2026-01-01T00:00:00Z'),
        periodEnd: new Date('2027-01-01T00:00:00Z'),
        now: new Date('2026-07-02T00:00:00Z'),
      });

      expect(charge.fullCycleAmountInCents).toBe(372000);
      expect(charge.amountInCents).toBe(Math.round((372000 * 183) / 365));
    });

    it('still charges units within the plan free count', () => {
      const charge = calculateProratedAddOnCharge({ ...base, currentCount: 2, billingCycle: BillingCycle.MONTHLY });

      expect(charge).toMatchObject({ requiresPayment: true, amountInCents: 8000 });
    });

    it('is free when the plan has no unit price', () => {
      const charge = calculateProratedAddOnCharge({ ...base, usageRules: [], currentCount: 0, billingCycle: BillingCycle.MONTHLY });

      expect(charge).toMatchObject({ requiresPayment: false, amountInCents: 0 });
    });

    it('applies the discount tier of the new unit only', () => {
      const charge = calculateProratedAddOnCharge({
        ...base,
        currentCount: 3,
        billingCycle: BillingCycle.MONTHLY,
        now: base.periodStart,
        discountTiers: [{ metric: SubscriptionUsageMetric.USER, thresholdCount: 4, discountPercent: 50 }],
      });

      expect(charge.fullCycleAmountInCents).toBe(15500);
    });

    it('charges nothing once the period has ended', () => {
      const charge = calculateProratedAddOnCharge({ ...base, currentCount: 3, billingCycle: BillingCycle.MONTHLY, now: new Date('2026-11-26T00:00:00Z') });

      expect(charge.requiresPayment).toBe(false);
    });

    it('floors a tiny prorated amount at the minimum checkout charge', () => {
      const charge = calculateProratedAddOnCharge({ ...base, currentCount: 3, billingCycle: BillingCycle.MONTHLY, now: new Date('2026-11-24T20:00:00Z') });

      expect(charge.amountInCents).toBe(2000);
    });
  });
});
