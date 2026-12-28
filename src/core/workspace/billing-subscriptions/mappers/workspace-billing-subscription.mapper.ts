import {
  BillingCycle,
  BillingMode,
  BillingPaymentAttemptStatus,
  BillingPaymentPurpose,
  BillingRefundStatus,
  CompanyStatus,
  CompanyUnitType,
  Prisma,
  SubscriptionInvoiceStatus,
  SubscriptionStatus,
  SubscriptionUsageMetric,
} from '#gr8neo/prisma/core';
import { getSubscriptionPlanPriceByCycle } from '../../../../common/utils/SubscriptionPlanPricing.util';
import { resolveEffectiveSubscriptionStatus } from '../../../../common/utils/subscription-access.util';
import type {
  WorkspaceBillingCompanySubscriptionItemResponseDto,
  WorkspaceBillingInvoiceItemResponseDto,
  WorkspaceBillingPaymentItemResponseDto,
  WorkspaceBillingPaymentMethodItemResponseDto,
  WorkspaceBillingSubscriptionSummaryResponseDto,
} from '../dto/workspace-billing-subscription-response.dto';
import type { WorkspaceBillingSubscriptionCompanyRecord } from '../prisma/workspace-billing-subscription.include';
import { calculateMetricAddOnQuote, calculateModuleAddOns, type UsageAddOnPriceLike } from '../utils/billing-quote.util';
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

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function unwrapProviderResourceAttributes(rawPayload: Prisma.JsonValue | null | undefined): Record<string, unknown> | null {
  const root = asRecord(rawPayload);
  if (!root) {
    return null;
  }

  const rootData = asRecord(root.data) ?? root;
  const rootAttributes = asRecord(rootData.attributes);
  if (!rootAttributes) {
    return rootData;
  }

  // Webhook event envelope: { data: { type: "event", attributes: { data: { id: "cs_...", attributes: { ... } } } } }
  const nestedResource = asRecord(rootAttributes.data);
  const nestedAttributes = asRecord(nestedResource?.attributes);
  if (nestedAttributes) {
    return nestedAttributes;
  }

  return rootAttributes;
}

function extractProviderPaymentDetails(rawPayload: Prisma.JsonValue | null | undefined): {
  paymentId: string | null;
  paymentIntentId: string | null;
  referenceNumber: string | null;
  methodType: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
} {
  const attributes = unwrapProviderResourceAttributes(rawPayload);
  if (!attributes) {
    return {
      paymentId: null,
      paymentIntentId: null,
      referenceNumber: null,
      methodType: null,
      cardBrand: null,
      cardLast4: null,
    };
  }

  const paymentsArray = Array.isArray(attributes.payments) ? attributes.payments : [];
  const firstPayment = asRecord(paymentsArray[0]);
  const firstPaymentAttributes = asRecord(firstPayment?.attributes);
  const paymentSource = asRecord(firstPaymentAttributes?.source);
  const paymentMethodDetails = asRecord(firstPaymentAttributes?.payment_method_details);
  const cardDetails = asRecord(paymentMethodDetails?.card) ?? asRecord(paymentSource?.card);
  const paymentIntent = asRecord(attributes.payment_intent);

  const paymentId = readString(firstPayment?.id) ?? readString(attributes.payment_id);
  const paymentIntentId = readString(paymentIntent?.id) ?? readString(firstPaymentAttributes?.payment_intent_id) ?? readString(attributes.payment_intent_id);
  const referenceNumber = readString(attributes.reference_number);
  const methodType =
    readString(attributes.payment_method_used) ??
    readString(paymentSource?.type) ??
    readString(paymentMethodDetails?.type) ??
    readString(attributes.payment_method_type) ??
    readString(firstPaymentAttributes?.payment_method_type);
  const cardBrand = readString(cardDetails?.brand);
  const cardLast4 = readString(cardDetails?.last4);

  return {
    paymentId,
    paymentIntentId,
    referenceNumber,
    methodType,
    cardBrand,
    cardLast4,
  };
}

function formatPaymentMethodName(rawMethod: string | null, cardBrand?: string | null, cardLast4?: string | null): string | null {
  if (cardLast4) {
    const brandLabel = cardBrand ? cardBrand.charAt(0).toUpperCase() + cardBrand.slice(1) : 'Card';
    return `${brandLabel} ending ${cardLast4}`;
  }

  if (!rawMethod) {
    return null;
  }

  const normalized = rawMethod.trim().toLowerCase();
  if (normalized === 'gcash') return 'GCash';
  if (normalized === 'paymaya' || normalized === 'maya') return 'Maya';
  if (normalized === 'qrph') return 'QRPh';
  if (normalized === 'dob' || normalized === 'bpi') return 'BPI Direct Debit';
  if (normalized === 'dob_ubp' || normalized === 'ubp') return 'UBP Direct Debit';
  if (normalized === 'card') return 'Card';
  if (normalized === 'grab_pay') return 'GrabPay';

  return rawMethod.charAt(0).toUpperCase() + rawMethod.slice(1);
}

function formatTransactionPaymentMethodDisplay(input: {
  rawPayload?: Prisma.JsonValue | null;
  paymentMethodType?: string | null;
  billingMode: BillingMode;
  fallbackCard?: { brand: string | null; last4: string | null } | null;
}): string {
  const extracted = extractProviderPaymentDetails(input.rawPayload);
  const methodLabel = formatPaymentMethodName(
    extracted.methodType ?? input.paymentMethodType ?? null,
    extracted.cardBrand ?? input.fallbackCard?.brand,
    extracted.cardLast4 ?? input.fallbackCard?.last4,
  );

  if (input.billingMode === BillingMode.MANUAL) {
    return methodLabel ? `${methodLabel} (Hosted checkout)` : 'Hosted checkout';
  }

  return methodLabel ?? 'Auto renewal card';
}

function advanceDateByBillingCycle(start: Date, cycle: BillingCycle): Date {
  const next = new Date(start);
  if (cycle === BillingCycle.YEARLY) {
    next.setFullYear(next.getFullYear() + 1);
    return next;
  }
  if (cycle === BillingCycle.QUARTERLY) {
    next.setMonth(next.getMonth() + 3);
    return next;
  }
  next.setMonth(next.getMonth() + 1);
  return next;
}

function resolveInvoiceEffectivePeriod(invoice: {
  status: SubscriptionInvoiceStatus;
  paidAt: Date | null;
  issuedAt: Date;
  dueAt: Date | null;
  periodStartAt: Date | null;
  periodEndAt: Date | null;
  billingCycle: BillingCycle | null;
  fallbackCycle: BillingCycle;
  isAddOn?: boolean;
}): { start: Date; end: Date } {
  const cycle = invoice.billingCycle ?? invoice.fallbackCycle;
  // Add-ons are prorated inside the current period; they never start a new one.
  if (!invoice.isAddOn && invoice.status === SubscriptionInvoiceStatus.PAID && invoice.paidAt) {
    if (!invoice.periodStartAt || invoice.paidAt.getTime() > invoice.periodStartAt.getTime()) {
      const start = invoice.paidAt;
      const end = advanceDateByBillingCycle(start, cycle);
      return { start, end };
    }
  }

  const start = invoice.periodStartAt ?? invoice.issuedAt;
  const end = invoice.periodEndAt ?? invoice.dueAt ?? advanceDateByBillingCycle(start, cycle);
  return { start, end };
}

function isAddOnPurpose(purpose: BillingPaymentPurpose | null | undefined): boolean {
  return (
    purpose === BillingPaymentPurpose.ADDITIONAL_USER ||
    purpose === BillingPaymentPurpose.ADDITIONAL_BRANCH ||
    purpose === BillingPaymentPurpose.ADDITIONAL_SATELLITE ||
    purpose === BillingPaymentPurpose.RENEWAL_ADDON
  );
}

function mapInvoiceCategory(purpose: BillingPaymentPurpose | null | undefined, billingReason: string | null | undefined): string {
  if (purpose === BillingPaymentPurpose.RENEWAL_ADDON) {
    return 'ADD_ON';
  }
  if (purpose === BillingPaymentPurpose.RENEWAL || billingReason?.toLowerCase().includes('renewal')) {
    return 'RENEWAL';
  }
  if (purpose === BillingPaymentPurpose.ADDITIONAL_COMPANY) {
    return 'ADDITIONAL_COMPANY';
  }
  if (purpose === BillingPaymentPurpose.ADDITIONAL_USER) {
    return 'ADDITIONAL_USER';
  }
  if (purpose === BillingPaymentPurpose.ADDITIONAL_BRANCH || purpose === BillingPaymentPurpose.ADDITIONAL_SATELLITE) {
    return 'ADD_ON';
  }
  return 'SUBSCRIPTION';
}

function mapInvoiceStatus(status: SubscriptionInvoiceStatus): string {
  switch (status) {
    case SubscriptionInvoiceStatus.PAID:
      return 'PAID';
    case SubscriptionInvoiceStatus.VOID:
      return 'CANCELED';
    case SubscriptionInvoiceStatus.EXPIRED:
    case SubscriptionInvoiceStatus.UNCOLLECTIBLE:
      return 'FAILED';
    case SubscriptionInvoiceStatus.DRAFT:
    case SubscriptionInvoiceStatus.OPEN:
    default:
      return 'OPEN';
  }
}

function mapPaymentAttemptStatus(status: BillingPaymentAttemptStatus): string {
  switch (status) {
    case BillingPaymentAttemptStatus.PAID:
      return 'PAID';
    case BillingPaymentAttemptStatus.CANCELED:
      return 'CANCELED';
    case BillingPaymentAttemptStatus.FAILED:
    case BillingPaymentAttemptStatus.EXPIRED:
      return 'FAILED';
    case BillingPaymentAttemptStatus.PENDING:
    case BillingPaymentAttemptStatus.AWAITING_PAYMENT:
    default:
      return 'PENDING';
  }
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
  usageAddOns: UsageAddOnPriceLike[] = [],
): WorkspaceBillingCompanySubscriptionItemResponseDto {
  const subscription = company.subscriptions[0] ?? null;

  // Collect all invoices across all company subscriptions and payment attempts
  type RawInvoiceRecord = NonNullable<WorkspaceBillingSubscriptionCompanyRecord['subscriptions'][number]['invoices']>[number];
  const invoicesById = new Map<number, RawInvoiceRecord>();

  for (const sub of company.subscriptions ?? []) {
    for (const invoice of sub.invoices ?? []) {
      invoicesById.set(invoice.id, invoice);
    }
  }

  for (const attempt of company.billingPaymentAttempts ?? []) {
    if (attempt.subscriptionInvoice && !invoicesById.has(attempt.subscriptionInvoice.id)) {
      invoicesById.set(attempt.subscriptionInvoice.id, {
        ...attempt.subscriptionInvoice,
        paymentAttempts: [attempt],
      });
    }
  }

  const allInvoices = [...invoicesById.values()].sort((a, b) => {
    const aTime = (a.issuedAt ?? a.createdAt ?? now).getTime();
    const bTime = (b.issuedAt ?? b.createdAt ?? now).getTime();
    return bTime - aTime || b.id - a.id;
  });

  // Add-on invoices are one-off prorated charges, not renewals, so they never define the subscription period.
  const latestPaidInvoice = allInvoices.find((inv) => inv.status === SubscriptionInvoiceStatus.PAID && !isAddOnPurpose(inv.purpose)) ?? null;

  const billingCycle = latestPaidInvoice?.billingCycle ?? subscription?.billingCycle ?? BillingCycle.MONTHLY;
  const billingMode = subscription?.billingMode ?? latestPaidInvoice?.billingMode ?? BillingMode.MANUAL;
  const branchCount = company._count?.units ?? 0;
  const units = company.units ?? [];
  const satelliteCount = units.filter((unit) => unit.type === CompanyUnitType.SATELLITE).length;
  const userCount = company._count?.memberships ?? 0;
  // The owner's seat is never billed, so it is neither counted nor returnable as a user add-on.
  const ownerUserId = company.createdByUser?.id ?? null;
  const allMemberships = company.memberships ?? [];
  const memberships = allMemberships.filter((membership) => membership.userId !== ownerUserId);
  // An owner seat scheduled before this rule stays listed so it can be undone.
  const listedMemberships = allMemberships.filter((membership) => membership.userId !== ownerUserId || membership.cancelAtPeriodEnd);
  // shortcut: without loaded memberships (companies the caller can't bill) the owner is assumed to be a member; load them if those totals matter.
  const ownerSeat = ownerUserId && (allMemberships.length === 0 || allMemberships.length !== memberships.length) ? 1 : 0;
  const activeModuleGrants = subscription?.addOns ?? [];
  // The next renewal bills only what is not scheduled to end with the current cycle.
  const renewalBranchCount = branchCount - units.filter((unit) => unit.cancelAtPeriodEnd).length;
  const renewalUserCount = Math.max(0, userCount - ownerSeat - memberships.filter((membership) => membership.cancelAtPeriodEnd).length);

  const prices = subscription?.plan.prices ?? [];
  const selectedPrice = getSubscriptionPlanPriceByCycle(prices, billingCycle) ?? subscription?.planPrice ?? prices[0] ?? null;
  const baseAmountInCents = selectedPrice?.priceInCents ?? latestPaidInvoice?.totalAmountInCents ?? 0;
  const baseListAmountInCents =
    selectedPrice?.compareAtInCents && selectedPrice.compareAtInCents > baseAmountInCents ? selectedPrice.compareAtInCents : baseAmountInCents;
  const baseDiscountAmountInCents = Math.max(0, baseListAmountInCents - baseAmountInCents);
  const baseDiscountPercent = baseListAmountInCents > 0 ? Math.round((baseDiscountAmountInCents / baseListAmountInCents) * 100) : 0;

  const usageRules = subscription?.plan.usageRules ?? [];
  const discountTiers = subscription?.plan.discountTiers ?? [];

  const pricing = { billingCycle, usageRules, discountTiers, usageAddOns };
  // Satellites are included in branchCount and share the Branch add-on price.
  const branchAddOn = calculateMetricAddOnQuote({ ...pricing, metric: SubscriptionUsageMetric.BRANCH, actualCount: renewalBranchCount });
  const userAddOn = calculateMetricAddOnQuote({ ...pricing, metric: SubscriptionUsageMetric.USER, actualCount: renewalUserCount });

  const moduleAddOns = calculateModuleAddOns(
    activeModuleGrants.filter((grant) => !grant.cancelAtPeriodEnd),
    billingCycle,
  );
  const moduleGrantAmounts = calculateModuleAddOns(activeModuleGrants, billingCycle);
  const cancellableAddOns = {
    users: listedMemberships.map((membership) => ({
      userId: membership.userId,
      name: membership.user.name,
      email: membership.user.email,
      role: membership.role,
      cancelAtPeriodEnd: membership.cancelAtPeriodEnd,
    })),
    units: units.map((unit) => ({ unitId: unit.id, name: unit.name, type: unit.type, cancelAtPeriodEnd: unit.cancelAtPeriodEnd })),
    modules: activeModuleGrants.map((grant, index) => ({
      grantId: grant.id,
      name: grant.addOn.name,
      billingAmountInCents: moduleGrantAmounts[index]?.billingAmountInCents ?? 0,
      cancelAtPeriodEnd: grant.cancelAtPeriodEnd,
    })),
  };

  const addOns = [branchAddOn, userAddOn];
  const addOnTotalInCents =
    addOns.reduce((sum, item) => sum + item.billingAmountInCents, 0) + moduleAddOns.reduce((sum, item) => sum + item.billingAmountInCents, 0);
  const subtotalInCents = baseAmountInCents + addOnTotalInCents;
  const totalDueInCents = subtotalInCents;

  // Determine effective period start & end, accounting for latest paid renewal invoice
  let effectiveStartDate = subscription?.currentPeriodStartAt ?? subscription?.startsAt ?? company.createdAt;
  let effectiveEndDate = subscription?.endsAt ?? subscription?.nextBillingAt ?? subscription?.trialEndsAt ?? null;
  let effectiveNextBillingAt = subscription?.nextBillingAt ?? null;

  if (latestPaidInvoice) {
    const resolvedInvoicePeriod = resolveInvoiceEffectivePeriod({
      status: latestPaidInvoice.status,
      paidAt: latestPaidInvoice.paidAt ?? null,
      issuedAt: latestPaidInvoice.issuedAt ?? company.createdAt,
      dueAt: latestPaidInvoice.dueAt ?? null,
      periodStartAt: latestPaidInvoice.periodStartAt ?? null,
      periodEndAt: latestPaidInvoice.periodEndAt ?? null,
      billingCycle: latestPaidInvoice.billingCycle ?? null,
      fallbackCycle: billingCycle,
    });

    if (!effectiveStartDate || resolvedInvoicePeriod.start.getTime() > effectiveStartDate.getTime()) {
      effectiveStartDate = resolvedInvoicePeriod.start;
    }
    if (!effectiveEndDate || resolvedInvoicePeriod.end.getTime() > effectiveEndDate.getTime()) {
      effectiveEndDate = resolvedInvoicePeriod.end;
    }
    if (!effectiveNextBillingAt || resolvedInvoicePeriod.end.getTime() > effectiveNextBillingAt.getTime()) {
      effectiveNextBillingAt = resolvedInvoicePeriod.end;
    }
  }

  const status =
    latestPaidInvoice && effectiveEndDate && effectiveEndDate.getTime() > now.getTime()
      ? SubscriptionStatus.ACTIVE
      : resolveCompanyEffectiveStatus(company, now);

  const renewalState = calculateRenewalAndTrialState({
    nextBillingAt: effectiveNextBillingAt,
    endsAt: effectiveEndDate,
    trialEndsAt: status === SubscriptionStatus.TRIALING ? subscription?.trialEndsAt : null,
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

  const openInvoices = allInvoices.filter((invoice) => invoice.status === SubscriptionInvoiceStatus.OPEN);
  const outstandingInCents = openInvoices.reduce((sum, invoice) => sum + (invoice.amountDueInCents ?? invoice.totalAmountInCents ?? 0), 0);
  // AUTO renewals bill the extras as a separate invoice; this is what the "Pay add-ons" checkout collects.
  const openAddOnDueInCents = openInvoices
    .filter((invoice) => invoice.purpose === BillingPaymentPurpose.RENEWAL_ADDON)
    .reduce((sum, invoice) => sum + (invoice.amountDueInCents ?? invoice.totalAmountInCents ?? 0), 0);

  const issuedDate = toIsoDateString(subscription?.startsAt ?? company.createdAt) ?? company.createdAt.toISOString().slice(0, 10);
  const subscriptionStartDate = toIsoDateString(effectiveStartDate) ?? issuedDate;
  const subscriptionEndDate = toIsoDateString(effectiveEndDate) ?? renewalState.renewalDate;

  const planName = subscription?.plan.name ?? latestPaidInvoice?.planName ?? 'Unassigned';
  const planCode = subscription?.plan.code ?? latestPaidInvoice?.planCode ?? 'UNASSIGNED';
  const planCurrency = subscription?.plan.currency ?? company.baseCurrencyCode ?? 'PHP';

  const mappedInvoices: WorkspaceBillingInvoiceItemResponseDto[] = allInvoices.map((invoice) => {
    const invoiceNo = invoice.invoiceNumber ?? invoice.externalInvoiceId ?? `GBN-INV-${invoice.id}`;
    const invoiceCycle = invoice.billingCycle ?? billingCycle;
    const invoiceMode = invoice.billingMode ?? billingMode;
    const amountInCents = invoice.totalAmountInCents ?? invoice.amountPaidInCents ?? invoice.amountDueInCents ?? 0;
    const period = resolveInvoiceEffectivePeriod({
      status: invoice.status,
      paidAt: invoice.paidAt ?? null,
      issuedAt: invoice.issuedAt ?? company.createdAt,
      dueAt: invoice.dueAt ?? null,
      periodStartAt: invoice.periodStartAt ?? null,
      periodEndAt: invoice.periodEndAt ?? null,
      billingCycle: invoice.billingCycle ?? null,
      fallbackCycle: invoiceCycle,
      isAddOn: isAddOnPurpose(invoice.purpose),
    });
    const paidAttempt = (invoice.paymentAttempts ?? []).find((att) => att.status === BillingPaymentAttemptStatus.PAID) ?? invoice.paymentAttempts?.[0];
    const providerDetails = extractProviderPaymentDetails(invoice.rawProviderPayload ?? paidAttempt?.rawProviderPayload);
    const description = invoice.description ?? `${invoice.planName ?? planName} (${invoiceCycle}) subscription`;

    return {
      id: invoice.id,
      invoiceNo,
      category: mapInvoiceCategory(invoice.purpose, invoice.billingReason),
      description,
      billingMode: invoiceMode,
      billingPeriodStart: toIsoDateString(period.start) ?? subscriptionStartDate,
      billingPeriodEnd: toIsoDateString(period.end) ?? subscriptionEndDate ?? subscriptionStartDate,
      issuedDate: toIsoDateString(invoice.issuedAt ?? invoice.createdAt) ?? issuedDate,
      paidDate: toIsoDateString(invoice.paidAt),
      status: mapInvoiceStatus(invoice.status),
      amountInCents,
      currencyCode: invoice.currency ?? planCurrency,
      // Free add-ons are zero PAID invoices; nothing was charged, so no payment method is shown.
      paymentMethodDisplay:
        amountInCents > 0 && (invoice.status === SubscriptionInvoiceStatus.PAID || paidAttempt)
          ? formatTransactionPaymentMethodDisplay({
              rawPayload: invoice.rawProviderPayload ?? paidAttempt?.rawProviderPayload,
              paymentMethodType: paidAttempt?.paymentMethodType,
              billingMode: invoiceMode,
              fallbackCard: matchedPaymentMethod,
            })
          : null,
      provider: invoice.billingProvider ?? 'PAYMONGO',
      providerReference:
        invoice.externalPaymentIntentId ??
        invoice.externalInvoiceId ??
        providerDetails.paymentIntentId ??
        providerDetails.paymentId ??
        providerDetails.referenceNumber,
      lineItems: [
        {
          label: description,
          amountInCents,
        },
      ],
    };
  });

  // Collect all payment attempts (and fallback paid invoices if no attempt record was created)
  type RawAttemptRecord = NonNullable<WorkspaceBillingSubscriptionCompanyRecord['billingPaymentAttempts']>[number];
  const attemptsById = new Map<number, RawAttemptRecord>();

  for (const attempt of company.billingPaymentAttempts ?? []) {
    attemptsById.set(attempt.id, attempt);
  }

  for (const invoice of allInvoices) {
    for (const attempt of invoice.paymentAttempts ?? []) {
      if (!attemptsById.has(attempt.id)) {
        attemptsById.set(attempt.id, {
          ...attempt,
          subscriptionInvoice: invoice,
        });
      }
    }
  }

  const allAttempts = [...attemptsById.values()].sort((a, b) => {
    const aTime = (a.confirmedAt ?? a.createdAt ?? now).getTime();
    const bTime = (b.confirmedAt ?? b.createdAt ?? now).getTime();
    return bTime - aTime || b.id - a.id;
  });

  const mappedPayments: WorkspaceBillingPaymentItemResponseDto[] = allAttempts.map((attempt) => {
    const linkedInvoice = attempt.subscriptionInvoice ?? invoicesById.get(attempt.subscriptionInvoiceId);
    const invoiceNo = linkedInvoice?.invoiceNumber ?? linkedInvoice?.externalInvoiceId ?? `GBN-INV-${attempt.subscriptionInvoiceId}`;
    const providerDetails = extractProviderPaymentDetails(attempt.rawProviderPayload ?? linkedInvoice?.rawProviderPayload);
    // Same rule as BillingRefundService: PENDING refunds already hold balance.
    const refundedInCents = (attempt.refunds ?? [])
      .filter((refund) => refund.status !== BillingRefundStatus.FAILED)
      .reduce((sum, refund) => sum + refund.amountInCents, 0);
    const isFullyRefunded = attempt.amountInCents > 0 && refundedInCents >= attempt.amountInCents;
    const mappedStatus = isFullyRefunded ? 'REFUNDED' : mapPaymentAttemptStatus(attempt.status);
    const paymentDate = attempt.confirmedAt ?? linkedInvoice?.paidAt ?? attempt.failedAt ?? attempt.canceledAt ?? attempt.expiredAt ?? attempt.createdAt;

    return {
      id: attempt.id,
      date: toIsoDateString(paymentDate) ?? issuedDate,
      paymentReference:
        attempt.externalPaymentId ??
        providerDetails.paymentId ??
        attempt.externalPaymentIntentId ??
        providerDetails.paymentIntentId ??
        providerDetails.referenceNumber ??
        attempt.externalCheckoutSessionId ??
        `GBN-${attempt.id}`,
      invoiceNo,
      paymentMethodDisplay: formatTransactionPaymentMethodDisplay({
        rawPayload: attempt.rawProviderPayload ?? linkedInvoice?.rawProviderPayload,
        paymentMethodType: attempt.paymentMethodType,
        billingMode: attempt.billingMode,
        fallbackCard: matchedPaymentMethod,
      }),
      status: mappedStatus,
      amountInCents: attempt.amountInCents,
      currencyCode: attempt.currency ?? planCurrency,
      billingMode: attempt.billingMode,
      provider: attempt.billingProvider ?? 'PAYMONGO',
      providerReference:
        attempt.externalPaymentIntentId ?? providerDetails.paymentIntentId ?? attempt.externalCheckoutSessionId ?? providerDetails.referenceNumber,
      refundedInCents,
      refundableInCents: attempt.status === BillingPaymentAttemptStatus.PAID ? Math.max(0, attempt.amountInCents - refundedInCents) : 0,
    };
  });

  // If there are PAID invoices that have no BillingPaymentAttempt row (e.g. webhook-only invoice), include them in payments too
  const invoiceNosWithPaidAttempt = new Set(mappedPayments.filter((p) => p.status === 'PAID' || p.status === 'REFUNDED').map((p) => p.invoiceNo));
  for (const invoice of allInvoices) {
    // Zero-amount PAID invoices are free add-ons: no money moved, so they are not payments.
    if (invoice.status === SubscriptionInvoiceStatus.PAID && (invoice.amountPaidInCents ?? invoice.totalAmountInCents ?? 0) > 0) {
      const invoiceNo = invoice.invoiceNumber ?? invoice.externalInvoiceId ?? `GBN-INV-${invoice.id}`;
      if (!invoiceNosWithPaidAttempt.has(invoiceNo)) {
        const providerDetails = extractProviderPaymentDetails(invoice.rawProviderPayload);
        mappedPayments.push({
          id: invoice.id,
          date: toIsoDateString(invoice.paidAt ?? invoice.issuedAt) ?? issuedDate,
          paymentReference:
            providerDetails.paymentId ?? invoice.externalPaymentIntentId ?? providerDetails.paymentIntentId ?? providerDetails.referenceNumber ?? invoiceNo,
          invoiceNo,
          paymentMethodDisplay: formatTransactionPaymentMethodDisplay({
            rawPayload: invoice.rawProviderPayload,
            billingMode: invoice.billingMode ?? billingMode,
            fallbackCard: matchedPaymentMethod,
          }),
          status: 'PAID',
          amountInCents: invoice.amountPaidInCents ?? invoice.totalAmountInCents ?? 0,
          currencyCode: invoice.currency ?? planCurrency,
          billingMode: invoice.billingMode ?? billingMode,
          provider: invoice.billingProvider ?? 'PAYMONGO',
          providerReference: invoice.externalPaymentIntentId ?? providerDetails.paymentIntentId ?? invoice.externalInvoiceId,
          refundedInCents: 0,
          refundableInCents: 0,
        });
      }
    }
  }

  const latestPaidPayment = mappedPayments.find((p) => p.status === 'PAID') ?? null;
  const lastPaymentMethodDisplay = latestPaidPayment?.paymentMethodDisplay ?? mappedInvoices.find((i) => i.status === 'PAID')?.paymentMethodDisplay ?? null;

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
    satelliteCount,
    userCount,
    plan: {
      id: subscription?.plan.id ?? null,
      code: planCode,
      name: planName,
      currency: planCurrency,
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
    moduleAddOns,
    cancellableAddOns,
    addOnsEndAt: toIsoDateString(subscription?.nextBillingAt),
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
    lastPaymentMethodDisplay,
    outstandingInCents,
    openAddOnDueInCents,
    invoices: mappedInvoices,
    payments: mappedPayments,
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
