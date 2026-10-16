import { BillingCycle } from '#gr8neo/prisma/core';
import { IsEnum, IsString, MinLength } from 'class-validator';

export class SelectOnboardingPlanDto {
  @IsString()
  @MinLength(1)
  planCode!: string;

  @IsEnum(BillingCycle)
  billingCycle!: BillingCycle;
}
