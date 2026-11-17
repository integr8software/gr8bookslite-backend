import { BillingCycle, Prisma, SubscriptionUsageMetric } from '#gr8neo/prisma/core';
import { calculateMetricAddOnQuote, getBillingCycleMonthMultiplier, getDiscountPercentForUnitCount } from './billing-quote.util';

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
});
