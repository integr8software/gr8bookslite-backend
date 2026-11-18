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

export type AddOnCyclePriceLike = {
  billingCycle: BillingCycle;
  priceInCents: number;
};

export type ModuleAddOnSubscriptionLike = {
  addOnId: number;
  billingCycle: BillingCycle;
  priceInCents: number;
  addOn: { name: string; prices: AddOnCyclePriceLike[] };
};

export type CalculatedModuleAddOn = {
  addOnId: number;
  name: string;
  billingAmountInCents: number;
};

/** Exact cycle price, else the monthly price scaled by the cycle multiplier (QUARTERLY has no catalog price). */
export function resolveAddOnPriceForCycle(prices: AddOnCyclePriceLike[], billingCycle: BillingCycle): number {
  const exact = prices.find((price) => price.billingCycle === billingCycle);
  if (exact) return exact.priceInCents;

  const monthly = prices.find((price) => price.billingCycle === BillingCycle.MONTHLY);
  return monthly ? monthly.priceInCents * getBillingCycleMonthMultiplier(billingCycle) : 0;
}

/** Module add-ons are always extra on top of the plan; the granted snapshot wins while the cycle is unchanged. */
export function calculateModuleAddOns(items: ModuleAddOnSubscriptionLike[], billingCycle: BillingCycle): CalculatedModuleAddOn[] {
  return items.map((item) => ({
    addOnId: item.addOnId,
    name: item.addOn.name,
    billingAmountInCents: item.billingCycle === billingCycle ? item.priceInCents : resolveAddOnPriceForCycle(item.addOn.prices, billingCycle),
  }));
}

/** Prisma args to load the built-in usage add-ons with their active prices. */
export const UsageAddOnPriceQuery = {
  where: { usageMetric: { not: null } },
  select: { usageMetric: true, isActive: true, prices: { where: { isActive: true }, select: { billingCycle: true, priceInCents: true } } },
} satisfies Prisma.AddOnFindManyArgs;

export type UsageAddOnPriceLike = {
  usageMetric: SubscriptionUsageMetric | null;
  isActive: boolean;
  prices: AddOnCyclePriceLike[];
};

function findActiveUsageAddOn(metric: SubscriptionUsageMetric, usageAddOns: UsageAddOnPriceLike[] = []) {
  return usageAddOns.find((addOn) => addOn.usageMetric === metric && addOn.isActive);
}

/** Satellites get their own price only once the Satellite usage add-on is active; until then they bill as branches. */
export function isSatelliteBilledSeparately(usageAddOns: UsageAddOnPriceLike[] = []): boolean {
  return !!findActiveUsageAddOn(SubscriptionUsageMetric.SATELLITE, usageAddOns);
}

/**
 * Price of one extra unit for a whole billing cycle. An active Add-Ons price (monthly or yearly) wins;
 * otherwise the plan's monthly unit price is scaled by the cycle multiplier.
 */
export function resolveUsageUnitCyclePriceInCents(input: {
  metric: SubscriptionUsageMetric;
  billingCycle: BillingCycle;
  usageRules: UsageRuleLike[];
  usageAddOns?: UsageAddOnPriceLike[];
}): number {
  const usageAddOn = findActiveUsageAddOn(input.metric, input.usageAddOns);
  if (usageAddOn) return Math.max(0, resolveAddOnPriceForCycle(usageAddOn.prices, input.billingCycle));

  const monthly = input.usageRules.find((rule) => rule.metric === input.metric)?.unitPriceInCents ?? 0;
  return Math.max(0, monthly) * getBillingCycleMonthMultiplier(input.billingCycle);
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
  usageAddOns?: UsageAddOnPriceLike[];
}): CalculatedAddOnQuote {
  const safeActualCount = Math.max(0, Math.floor(input.actualCount));
  const usageRule = input.usageRules.find((rule) => rule.metric === input.metric);
  const includedCount = Math.max(0, usageRule?.freeCount ?? 0);
  const extraCount = Math.max(0, safeActualCount - includedCount);
  const cycleMultiplier = getBillingCycleMonthMultiplier(input.billingCycle);
  const unitCyclePriceInCents = resolveUsageUnitCyclePriceInCents(input);
  const monthlyUnitPriceInCents = Math.round(unitCyclePriceInCents / cycleMultiplier);

  let netCycleChargeCents = 0;
  for (let currentUnitCount = includedCount + 1; currentUnitCount <= safeActualCount; currentUnitCount += 1) {
    const discountPercent = getDiscountPercentForUnitCount({
      count: currentUnitCount,
      metric: input.metric,
      discountTiers: input.discountTiers,
    });
    netCycleChargeCents += unitCyclePriceInCents * (1 - discountPercent / 100);
  }

  const billingAmountInCents = Math.round(netCycleChargeCents);
  const netMonthlyAmountInCents = Math.round(billingAmountInCents / cycleMultiplier);
  const grossBillingAmountInCents = extraCount * unitCyclePriceInCents;
  const grossMonthlyAmountInCents = Math.round(grossBillingAmountInCents / cycleMultiplier);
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
  usageAddOns?: UsageAddOnPriceLike[];
}): ProratedAddOnCharge {
  const unitCyclePriceInCents = resolveUsageUnitCyclePriceInCents(input);
  const discountPercent = getDiscountPercentForUnitCount({ count: input.currentCount + 1, metric: input.metric, discountTiers: input.discountTiers });
  const fullCycleAmountInCents = Math.round(unitCyclePriceInCents * (1 - discountPercent / 100));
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
