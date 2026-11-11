import { BillingCycle, BillingMode, CompanyStatus, SubscriptionStatus, SubscriptionUsageMetric } from '#gr8neo/prisma/core';
import { getSubscriptionPlanPriceByCycle } from '../../../../common/utils/SubscriptionPlanPricing.util';
import { resolveEffectiveSubscriptionStatus } from '../../../../common/utils/subscription-access.util';
import type {
  WorkspaceBillingCompanySubscriptionItemResponseDto,
  WorkspaceBillingPaymentMethodItemResponseDto,
  WorkspaceBillingSubscriptionSummaryResponseDto,
} from '../dto/workspace-billing-subscription-response.dto';
import type { WorkspaceBillingSubscriptionCompanyRecord } from '../prisma/workspace-billing-subscription.include';
import { calculateMetricAddOnQuote } from '../utils/billing-quote.util';
import { calculateRenewalAndTrialState, isUpcomingOrAttentionRenewalState, toIsoDateString } from '../utils/renewal-state.util';

export function mapWorkspaceBillingPaymentMethod(method: {
  id: number;
  externalPaymentMethodId: string;
  type: string;
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  isDefault: boolean;
}): WorkspaceBillingPaymentMethodItemResponseDto {
  return {
    id: method.id,
    externalPaymentMethodId: method.externalPaymentMethodId,
    type: method.type,
    brand: method.brand,
    last4: method.last4,
    expMonth: method.expMonth,
    expYear: method.expYear,
    isDefault: method.isDefault,
  };
}

function resolveCompanyEffectiveStatus(company: WorkspaceBillingSubscriptionCompanyRecord, now: Date): SubscriptionStatus {
  const subscription = company.subscriptions[0];
  const resolved = resolveEffectiveSubscriptionStatus(subscription, now);
  if (resolved) {
    return resolved;
  }

  if (!company.isActive || company.status === CompanyStatus.SUSPENDED) {
    return SubscriptionStatus.EXPIRED;
  }

  if (company.status === CompanyStatus.ACTIVE) {
    return SubscriptionStatus.ACTIVE;
  }

  return SubscriptionStatus.INCOMPLETE;
}

export function mapWorkspaceBillingCompanySubscription(
  company: WorkspaceBillingSubscriptionCompanyRecord,
  now = new Date(),
): WorkspaceBillingCompanySubscriptionItemResponseDto {
  const subscription = company.subscriptions[0] ?? null;
  const status = resolveCompanyEffectiveStatus(company, now);
  const billingCycle = subscription?.billingCycle ?? BillingCycle.MONTHLY;
  const billingMode = subscription?.billingMode ?? BillingMode.MANUAL;
  const branchCount = company._count?.units ?? 0;
  const userCount = company._count?.memberships ?? 0;

  const prices = subscription?.plan.prices ?? [];
  const selectedPrice = subscription?.planPrice ?? getSubscriptionPlanPriceByCycle(prices, billingCycle) ?? prices[0] ?? null;
  const baseAmountInCents = selectedPrice?.priceInCents ?? 0;
  const baseListAmountInCents =
    selectedPrice?.compareAtInCents && selectedPrice.compareAtInCents > baseAmountInCents ? selectedPrice.compareAtInCents : baseAmountInCents;
  const baseDiscountAmountInCents = Math.max(0, baseListAmountInCents - baseAmountInCents);
  const baseDiscountPercent = baseListAmountInCents > 0 ? Math.round((baseDiscountAmountInCents / baseListAmountInCents) * 100) : 0;

  const usageRules = subscription?.plan.usageRules ?? [];
  const discountTiers = subscription?.plan.discountTiers ?? [];

  const branchAddOn = calculateMetricAddOnQuote({
    metric: SubscriptionUsageMetric.BRANCH,
    actualCount: branchCount,
    billingCycle,
    usageRules,
    discountTiers,
  });
  const userAddOn = calculateMetricAddOnQuote({
    metric: SubscriptionUsageMetric.USER,
    actualCount: userCount,
    billingCycle,
    usageRules,
    discountTiers,
  });

  const addOns = [branchAddOn, userAddOn];
  const addOnTotalInCents = branchAddOn.billingAmountInCents + userAddOn.billingAmountInCents;
  const subtotalInCents = baseAmountInCents + addOnTotalInCents;
  const totalDueInCents = subtotalInCents;

  const renewalState = calculateRenewalAndTrialState({
    nextBillingAt: subscription?.nextBillingAt,
    endsAt: subscription?.endsAt,
    trialEndsAt: subscription?.trialEndsAt,
    cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
    now,
  });

  const matchedPaymentMethod =
    (subscription?.externalPaymentMethodId
      ? (subscription.paymentMethods.find((method) => method.externalPaymentMethodId === subscription.externalPaymentMethodId) ??
        company.billingPaymentMethods.find((method) => method.externalPaymentMethodId === subscription.externalPaymentMethodId))
      : undefined) ??
    subscription?.paymentMethods[0] ??
    company.billingPaymentMethods[0] ??
    null;

  const outstandingInCents = (subscription?.invoices ?? []).reduce((sum, invoice) => sum + (invoice.amountDueInCents ?? invoice.totalAmountInCents ?? 0), 0);

  const issuedDate = toIsoDateString(subscription?.startsAt ?? company.createdAt) ?? company.createdAt.toISOString().slice(0, 10);
  const subscriptionStartDate =
    toIsoDateString(subscription?.currentPeriodStartAt ?? subscription?.startsAt ?? company.createdAt) ?? company.createdAt.toISOString().slice(0, 10);
  const subscriptionEndDate = toIsoDateString(subscription?.endsAt ?? subscription?.nextBillingAt ?? subscription?.trialEndsAt) ?? renewalState.renewalDate;

  return {
    companyId: company.id,
    companyName: company.name,
    subscriptionId: subscription?.id ?? null,
    status,
    billingCycle,
    billingMode,
    issuedDate,
    subscriptionStartDate,
    subscriptionEndDate,
    branchCount,
    userCount,
    plan: {
      id: subscription?.plan.id ?? null,
      code: subscription?.plan.code ?? 'UNASSIGNED',
      name: subscription?.plan.name ?? 'Unassigned',
      currency: subscription?.plan.currency ?? company.baseCurrencyCode ?? 'PHP',
    },
    pricing: {
      baseAmountInCents,
      baseListAmountInCents,
      baseDiscountAmountInCents,
      baseDiscountPercent,
      addOnTotalInCents,
      subtotalInCents,
      totalDueInCents,
    },
    addOns,
    renewal: {
      date: renewalState.renewalDate,
      state: renewalState.state,
      daysUntil: renewalState.daysUntilRenewal,
      statusLabel: renewalState.statusLabel,
      trialEndsAt: renewalState.trialEndsAt,
      trialDaysRemaining: renewalState.trialDaysRemaining,
      trialStatusLabel: renewalState.trialStatusLabel,
      cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
    },
    paymentMethod: matchedPaymentMethod ? mapWorkspaceBillingPaymentMethod(matchedPaymentMethod) : null,
    outstandingInCents,
  };
}

export function buildWorkspaceBillingSubscriptionSummary(
  items: WorkspaceBillingCompanySubscriptionItemResponseDto[],
): WorkspaceBillingSubscriptionSummaryResponseDto {
  const uniquePlanNames = [...new Set(items.map((item) => item.plan.name).filter((name) => name && name !== 'Unassigned'))];
  const planSummaryLabel =
    uniquePlanNames.length === 0 ? 'No active plans' : uniquePlanNames.length === 1 ? (uniquePlanNames[0] ?? 'No active plans') : 'Mixed company plans';

  let upcomingBillingInCents = 0;
  let outstandingInCents = 0;
  let needsAttentionCount = 0;
  let pastDueCount = 0;

  for (const item of items) {
    const isPastDue = item.status === SubscriptionStatus.PAST_DUE || item.status === SubscriptionStatus.UNPAID;
    const isAttention = isUpcomingOrAttentionRenewalState(item.renewal.state) || isPastDue;

    if (isUpcomingOrAttentionRenewalState(item.renewal.state)) {
      upcomingBillingInCents += item.pricing.totalDueInCents;
    }

    outstandingInCents += item.outstandingInCents;

    if (isAttention) {
      needsAttentionCount += 1;
    }

    if (isPastDue) {
      pastDueCount += 1;
    }
  }

  return {
    companyCount: items.length,
    upcomingBillingInCents,
    outstandingInCents,
    needsAttentionCount,
    pastDueCount,
    planSummaryLabel,
  };
}
