import { BillingCycle, Prisma, SubscriptionUsageMetric } from '#gr8neo/prisma/core';

export type UsageRuleLike = {
  metric: SubscriptionUsageMetric;
  freeCount: number;
  unitPriceInCents: number;
};

export type DiscountTierLike = {
  metric: SubscriptionUsageMetric;
  thresholdCount: number;
  discountPercent: Prisma.Decimal | number;
};

export type CalculatedAddOnReductionTier = {
  thresholdCount: number;
  discountPercent: number;
};

export type CalculatedAddOnQuote = {
  metric: SubscriptionUsageMetric;
  actualCount: number;
  includedCount: number;
  extraCount: number;
  monthlyUnitPriceInCents: number;
  grossMonthlyAmountInCents: number;
  netMonthlyAmountInCents: number;
  grossBillingAmountInCents: number;
  billingAmountInCents: number;
  reductionAmountInCents: number;
  reductionPercent: number;
  reductionTiers: CalculatedAddOnReductionTier[];
};

export function getBillingCycleMonthMultiplier(billingCycle: BillingCycle): number {
  switch (billingCycle) {
    case BillingCycle.YEARLY:
      return 12;
    case BillingCycle.QUARTERLY:
      return 3;
    case BillingCycle.MONTHLY:
    default:
      return 1;
  }
}

export function getDiscountPercentForUnitCount(input: { count: number; metric: SubscriptionUsageMetric; discountTiers: DiscountTierLike[] }): number {
  let highestDiscount = 0;

  for (const tier of input.discountTiers) {
    if (tier.metric !== input.metric || input.count < tier.thresholdCount) {
      continue;
    }

    const percent = typeof tier.discountPercent === 'number' ? tier.discountPercent : tier.discountPercent.toNumber();
    if (percent > highestDiscount) {
      highestDiscount = percent;
    }
  }

  return Math.min(100, Math.max(0, highestDiscount));
}

export function calculateMetricAddOnQuote(input: {
  metric: SubscriptionUsageMetric;
  actualCount: number;
  billingCycle: BillingCycle;
  usageRules: UsageRuleLike[];
  discountTiers: DiscountTierLike[];
}): CalculatedAddOnQuote {
  const safeActualCount = Math.max(0, Math.floor(input.actualCount));
  const usageRule = input.usageRules.find((rule) => rule.metric === input.metric);
  const includedCount = Math.max(0, usageRule?.freeCount ?? 0);
  const monthlyUnitPriceInCents = Math.max(0, usageRule?.unitPriceInCents ?? 0);
  const extraCount = Math.max(0, safeActualCount - includedCount);
  const cycleMultiplier = getBillingCycleMonthMultiplier(input.billingCycle);

  let netMonthlyChargeCents = 0;
  for (let currentUnitCount = includedCount + 1; currentUnitCount <= safeActualCount; currentUnitCount += 1) {
    const discountPercent = getDiscountPercentForUnitCount({
      count: currentUnitCount,
      metric: input.metric,
      discountTiers: input.discountTiers,
    });
    netMonthlyChargeCents += monthlyUnitPriceInCents * (1 - discountPercent / 100);
  }

  const netMonthlyAmountInCents = Math.round(netMonthlyChargeCents);
  const grossMonthlyAmountInCents = extraCount * monthlyUnitPriceInCents;
  const grossBillingAmountInCents = grossMonthlyAmountInCents * cycleMultiplier;
  const billingAmountInCents = netMonthlyAmountInCents * cycleMultiplier;
  const reductionAmountInCents = Math.max(0, grossBillingAmountInCents - billingAmountInCents);
  const reductionPercent = grossBillingAmountInCents > 0 ? Math.round((reductionAmountInCents / grossBillingAmountInCents) * 100) : 0;

  const reductionTiers = input.discountTiers
    .filter((tier) => tier.metric === input.metric)
    .map((tier) => ({
      thresholdCount: tier.thresholdCount,
      discountPercent: typeof tier.discountPercent === 'number' ? tier.discountPercent : tier.discountPercent.toNumber(),
    }))
    .sort((left, right) => left.thresholdCount - right.thresholdCount);

  return {
    metric: input.metric,
    actualCount: safeActualCount,
    includedCount,
    extraCount,
    monthlyUnitPriceInCents,
    grossMonthlyAmountInCents,
    netMonthlyAmountInCents,
    grossBillingAmountInCents,
    billingAmountInCents,
    reductionAmountInCents,
    reductionPercent,
    reductionTiers,
  };
}

// shortcut: assumes PayMongo's ₱20 minimum checkout amount; verify against PayMongo and adjust if it differs.
export const MinimumAddOnChargeInCents = 2000;

export type ProratedAddOnCharge = {
  requiresPayment: boolean;
  amountInCents: number;
  fullCycleAmountInCents: number;
  daysRemaining: number;
  daysInPeriod: number;
};

const MillisecondsPerDay = 24 * 60 * 60 * 1000;

/**
 * Charge for adding ONE more unit (user/branch) to a company that already has `currentCount`,
 * prorated from `now` to the end of the current billing period. Every add is paid for the rest of
 * the period, even inside the plan's free count; only a plan with no unit price makes it free.
 */
export function calculateProratedAddOnCharge(input: {
  metric: SubscriptionUsageMetric;
  currentCount: number;
  billingCycle: BillingCycle;
  usageRules: UsageRuleLike[];
  discountTiers: DiscountTierLike[];
  periodStart: Date;
  periodEnd: Date;
  now: Date;
}): ProratedAddOnCharge {
  const unitPriceInCents = Math.max(0, input.usageRules.find((rule) => rule.metric === input.metric)?.unitPriceInCents ?? 0);
  const discountPercent = getDiscountPercentForUnitCount({ count: input.currentCount + 1, metric: input.metric, discountTiers: input.discountTiers });
  const fullCycleAmountInCents = Math.round(unitPriceInCents * (1 - discountPercent / 100) * getBillingCycleMonthMultiplier(input.billingCycle));
  const periodMs = input.periodEnd.getTime() - input.periodStart.getTime();
  const remainingMs = Math.min(periodMs, Math.max(0, input.periodEnd.getTime() - input.now.getTime()));
  const fraction = periodMs > 0 ? remainingMs / periodMs : 0;
  const prorated = Math.round(fullCycleAmountInCents * fraction);

  return {
    requiresPayment: prorated > 0,
    amountInCents: prorated > 0 ? Math.max(prorated, MinimumAddOnChargeInCents) : 0,
    fullCycleAmountInCents,
    daysRemaining: Math.ceil(remainingMs / MillisecondsPerDay),
    daysInPeriod: Math.round(periodMs / MillisecondsPerDay),
  };
}
