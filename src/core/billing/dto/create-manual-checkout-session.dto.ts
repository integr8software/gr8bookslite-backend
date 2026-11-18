import { BillingCycle, BillingPaymentPurpose } from '#gr8neo/prisma/core';
import { IsEnum, IsInt, IsOptional, IsString, IsUrl, Min } from 'class-validator';

export class CreateManualCheckoutSessionDto {
  @IsEnum(BillingPaymentPurpose)
  purpose!: BillingPaymentPurpose;

  // Required for ONBOARDING / RENEWAL / ADDITIONAL_COMPANY. Add-on purposes use the company's current subscription.
  @IsOptional()
  @IsString()
  planCode?: string;

  @IsOptional()
  @IsEnum(BillingCycle)
  billingCycle?: BillingCycle;

  @IsOptional()
  @IsInt()
  @Min(1)
  companyId?: number;

  @IsUrl({ require_tld: false })
  successUrl!: string;

  @IsUrl({ require_tld: false })
  cancelUrl!: string;
}
