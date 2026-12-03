import { ApiProperty } from '@nestjs/swagger';
import { BillingCycle, BillingMode, CompanyUnitType, MembershipRole, SubscriptionStatus, SubscriptionUsageMetric } from '#gr8neo/prisma/core';
import { WorkspaceBillingRenewalStates, type WorkspaceBillingRenewalStateCode } from '../utils/renewal-state.util';

export class WorkspaceBillingAddOnReductionTierResponseDto {
  @ApiProperty()
  thresholdCount!: number;

  @ApiProperty()
  discountPercent!: number;
}

export class WorkspaceBillingAddOnQuoteResponseDto {
  @ApiProperty({ enum: SubscriptionUsageMetric })
  metric!: SubscriptionUsageMetric;

  @ApiProperty()
  actualCount!: number;

  @ApiProperty()
  includedCount!: number;

  @ApiProperty()
  extraCount!: number;

  @ApiProperty()
  monthlyUnitPriceInCents!: number;

  @ApiProperty()
  grossMonthlyAmountInCents!: number;

  @ApiProperty()
  netMonthlyAmountInCents!: number;

  @ApiProperty()
  grossBillingAmountInCents!: number;

  @ApiProperty()
  billingAmountInCents!: number;

  @ApiProperty()
  reductionAmountInCents!: number;

  @ApiProperty()
  reductionPercent!: number;

  @ApiProperty({ type: () => [WorkspaceBillingAddOnReductionTierResponseDto] })
  reductionTiers!: WorkspaceBillingAddOnReductionTierResponseDto[];
}

export class WorkspaceBillingModuleAddOnResponseDto {
  @ApiProperty()
  addOnId!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  billingAmountInCents!: number;
}

export class WorkspaceBillingCompanyPlanResponseDto {
  @ApiProperty({ nullable: true })
  id!: number | null;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  currency!: string;
}

export class WorkspaceBillingCompanyPricingResponseDto {
  @ApiProperty()
  baseAmountInCents!: number;

  @ApiProperty()
  baseListAmountInCents!: number;

  @ApiProperty()
  baseDiscountAmountInCents!: number;

  @ApiProperty()
  baseDiscountPercent!: number;

  @ApiProperty()
  addOnTotalInCents!: number;

  @ApiProperty()
  subtotalInCents!: number;

  @ApiProperty()
  totalDueInCents!: number;
}

export class WorkspaceBillingCompanyRenewalResponseDto {
  @ApiProperty({ nullable: true })
  date!: string | null;

  @ApiProperty({ enum: WorkspaceBillingRenewalStates })
  state!: WorkspaceBillingRenewalStateCode;

  @ApiProperty({ nullable: true })
  daysUntil!: number | null;

  @ApiProperty()
  statusLabel!: string;

  @ApiProperty({ nullable: true })
  trialEndsAt!: string | null;

  @ApiProperty({ nullable: true })
  trialDaysRemaining!: number | null;

  @ApiProperty({ nullable: true })
  trialStatusLabel!: string | null;

  @ApiProperty()
  cancelAtPeriodEnd!: boolean;
}

export class WorkspaceBillingPaymentMethodItemResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  externalPaymentMethodId!: string;

  @ApiProperty()
  type!: string;

  @ApiProperty({ nullable: true })
  brand!: string | null;

  @ApiProperty({ nullable: true })
  last4!: string | null;

  @ApiProperty({ nullable: true })
  expMonth!: number | null;

  @ApiProperty({ nullable: true })
  expYear!: number | null;

  @ApiProperty()
  isDefault!: boolean;
}

export class WorkspaceBillingInvoiceLineItemResponseDto {
  @ApiProperty()
  label!: string;

  @ApiProperty()
  amountInCents!: number;
}

export class WorkspaceBillingInvoiceItemResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  invoiceNo!: string;

  @ApiProperty()
  category!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ enum: BillingMode })
  billingMode!: BillingMode;

  @ApiProperty()
  billingPeriodStart!: string;

  @ApiProperty()
  billingPeriodEnd!: string;

  @ApiProperty()
  issuedDate!: string;

  @ApiProperty({ nullable: true })
  paidDate!: string | null;

  @ApiProperty()
  status!: string;

  @ApiProperty()
  amountInCents!: number;

  @ApiProperty()
  currencyCode!: string;

  @ApiProperty({ nullable: true })
  paymentMethodDisplay!: string | null;

  @ApiProperty({ nullable: true })
  provider!: string | null;

  @ApiProperty({ nullable: true })
  providerReference!: string | null;

  @ApiProperty({ type: () => [WorkspaceBillingInvoiceLineItemResponseDto] })
  lineItems!: WorkspaceBillingInvoiceLineItemResponseDto[];
}

export class WorkspaceBillingPaymentItemResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  date!: string;

  @ApiProperty()
  paymentReference!: string;

  @ApiProperty()
  invoiceNo!: string;

  @ApiProperty()
  paymentMethodDisplay!: string;

  @ApiProperty()
  status!: string;

  @ApiProperty()
  amountInCents!: number;

  @ApiProperty()
  currencyCode!: string;

  @ApiProperty({ enum: BillingMode })
  billingMode!: BillingMode;

  @ApiProperty({ nullable: true })
  provider!: string | null;

  @ApiProperty({ nullable: true })
  providerReference!: string | null;

  @ApiProperty({ description: 'Sum of SUCCEEDED and PENDING refunds on this payment.' })
  refundedInCents!: number;

  @ApiProperty({ description: 'Amount still refundable. Always 0 for paid-invoice fallback rows (their id is an invoice id).' })
  refundableInCents!: number;
}

export class WorkspaceBillingCancellableUserResponseDto {
  @ApiProperty()
  userId!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ enum: MembershipRole })
  role!: MembershipRole;

  @ApiProperty({ description: 'Ends when the current billing cycle ends; not billed at renewal.' })
  cancelAtPeriodEnd!: boolean;
}

export class WorkspaceBillingCancellableUnitResponseDto {
  @ApiProperty()
  unitId!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: CompanyUnitType })
  type!: CompanyUnitType;

  @ApiProperty({ description: 'Ends when the current billing cycle ends; not billed at renewal.' })
  cancelAtPeriodEnd!: boolean;
}

export class WorkspaceBillingCancellableModuleResponseDto {
  @ApiProperty({ description: 'CompanySubscriptionAddOn id.' })
  grantId!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  billingAmountInCents!: number;

  @ApiProperty({ description: 'Ends when the current billing cycle ends; not billed at renewal.' })
  cancelAtPeriodEnd!: boolean;
}

export class WorkspaceBillingCancellableAddOnsResponseDto {
  @ApiProperty({ type: () => [WorkspaceBillingCancellableUserResponseDto] })
  users!: WorkspaceBillingCancellableUserResponseDto[];

  @ApiProperty({ type: () => [WorkspaceBillingCancellableUnitResponseDto] })
  units!: WorkspaceBillingCancellableUnitResponseDto[];

  @ApiProperty({ type: () => [WorkspaceBillingCancellableModuleResponseDto] })
  modules!: WorkspaceBillingCancellableModuleResponseDto[];
}

export class WorkspaceBillingCompanySubscriptionItemResponseDto {
  @ApiProperty()
  companyId!: number;

  @ApiProperty()
  companyName!: string;

  @ApiProperty({ nullable: true })
  subscriptionId!: number | null;

  @ApiProperty({ enum: SubscriptionStatus })
  status!: SubscriptionStatus;

  @ApiProperty({ enum: BillingCycle })
  billingCycle!: BillingCycle;

  @ApiProperty({ enum: BillingMode })
  billingMode!: BillingMode;

  @ApiProperty()
  issuedDate!: string;

  @ApiProperty()
  subscriptionStartDate!: string;

  @ApiProperty({ nullable: true })
  subscriptionEndDate!: string | null;

  @ApiProperty({ description: 'Active branches and satellites.' })
  branchCount!: number;

  @ApiProperty({ description: 'Active satellites (included in branchCount).' })
  satelliteCount!: number;

  @ApiProperty()
  userCount!: number;

  @ApiProperty({ type: () => WorkspaceBillingCompanyPlanResponseDto })
  plan!: WorkspaceBillingCompanyPlanResponseDto;

  @ApiProperty({ type: () => WorkspaceBillingCompanyPricingResponseDto })
  pricing!: WorkspaceBillingCompanyPricingResponseDto;

  @ApiProperty({ type: () => [WorkspaceBillingAddOnQuoteResponseDto] })
  addOns!: WorkspaceBillingAddOnQuoteResponseDto[];

  @ApiProperty({
    type: () => [WorkspaceBillingModuleAddOnResponseDto],
    description: 'Module add-ons billed at the next renewal (scheduled cancellations excluded).',
  })
  moduleAddOns!: WorkspaceBillingModuleAddOnResponseDto[];

  @ApiProperty({ type: () => WorkspaceBillingCancellableAddOnsResponseDto })
  cancellableAddOns!: WorkspaceBillingCancellableAddOnsResponseDto;

  @ApiProperty({ nullable: true, description: 'Date scheduled add-on cancellations take effect (the subscription next billing date).' })
  addOnsEndAt!: string | null;

  @ApiProperty({ type: () => WorkspaceBillingCompanyRenewalResponseDto })
  renewal!: WorkspaceBillingCompanyRenewalResponseDto;

  @ApiProperty({ type: () => WorkspaceBillingPaymentMethodItemResponseDto, nullable: true })
  paymentMethod!: WorkspaceBillingPaymentMethodItemResponseDto | null;

  @ApiProperty({ nullable: true })
  lastPaymentMethodDisplay!: string | null;

  @ApiProperty()
  outstandingInCents!: number;

  @ApiProperty({ description: 'Unpaid renewal add-on charges (branches, satellites, users, module add-ons) payable via a RENEWAL_ADDON checkout.' })
  openAddOnDueInCents!: number;

  @ApiProperty({ type: () => [WorkspaceBillingInvoiceItemResponseDto] })
  invoices!: WorkspaceBillingInvoiceItemResponseDto[];

  @ApiProperty({ type: () => [WorkspaceBillingPaymentItemResponseDto] })
  payments!: WorkspaceBillingPaymentItemResponseDto[];
}

export class WorkspaceBillingSubscriptionSummaryResponseDto {
  @ApiProperty()
  companyCount!: number;

  @ApiProperty()
  upcomingBillingInCents!: number;

  @ApiProperty()
  outstandingInCents!: number;

  @ApiProperty()
  needsAttentionCount!: number;

  @ApiProperty()
  pastDueCount!: number;

  @ApiProperty()
  planSummaryLabel!: string;
}

export class WorkspaceBillingSubscriptionsResponseDto {
  @ApiProperty({ type: () => WorkspaceBillingSubscriptionSummaryResponseDto })
  summary!: WorkspaceBillingSubscriptionSummaryResponseDto;

  @ApiProperty({ type: () => [WorkspaceBillingCompanySubscriptionItemResponseDto] })
  companies!: WorkspaceBillingCompanySubscriptionItemResponseDto[];

  @ApiProperty({ type: () => [WorkspaceBillingPaymentMethodItemResponseDto] })
  paymentMethods!: WorkspaceBillingPaymentMethodItemResponseDto[];
}
