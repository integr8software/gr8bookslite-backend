import { BillingPaymentPurpose } from '#gr8neo/prisma/core';
import { IsIn, IsInt, IsString, IsUrl, Min } from 'class-validator';

export const AddOnPurposes = [
  BillingPaymentPurpose.ADDITIONAL_USER,
  BillingPaymentPurpose.ADDITIONAL_BRANCH,
  BillingPaymentPurpose.ADDITIONAL_SATELLITE,
] as const;
export type AddOnPurpose = (typeof AddOnPurposes)[number];

export class AddOnQuoteDto {
  @IsInt()
  @Min(1)
  companyId!: number;

  @IsIn(AddOnPurposes)
  purpose!: AddOnPurpose;
}

export class AddOnChargeDto extends AddOnQuoteDto {
  /** Where PayMongo sends the user back after 3-D Secure. */
  @IsString()
  @IsUrl({ require_tld: false })
  returnUrl!: string;
}

export class AddOnChargeResponseDto {
  status!: 'PAID' | 'REDIRECT' | 'FAILED';
  paymentAttemptId!: number;
  redirectUrl?: string;
  message?: string;
}

export class AddOnQuotePaymentMethodDto {
  brand!: string | null;
  last4!: string | null;
}

export class AddOnQuoteResponseDto {
  billingMode!: 'MANUAL' | 'AUTO';
  paymentMethod!: AddOnQuotePaymentMethodDto | null;
  requiresPayment!: boolean;
  /** Why nothing is charged, so the form can say so instead of saving silently. Null when a payment is due. */
  noChargeReason!: 'NO_ACTIVE_SUBSCRIPTION' | 'NO_ADD_ON_PRICE' | null;
  /** A confirmed, unused payment from this user in the last 24h (e.g. the save failed after paying). Reused instead of charging again. */
  unusedPaymentAttemptId!: number | null;
  amountInCents!: number;
  fullCycleAmountInCents!: number;
  currency!: string;
  billingCycle!: string | null;
  periodStartAt!: string | null;
  periodEndAt!: string | null;
  daysRemaining!: number;
  daysInPeriod!: number;
}

export class UsageAddOnAvailabilityResponseDto {
  /** New branches and satellites can be purchased (shared Branch add-on is ACTIVE). */
  branch!: boolean;
  /** New users can be purchased (User add-on is ACTIVE). */
  user!: boolean;
}
