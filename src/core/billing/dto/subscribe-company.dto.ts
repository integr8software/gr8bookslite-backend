import { BillingCycle } from '#gr8neo/prisma/core';
import { IsEnum, IsNotEmpty, IsString } from 'class-validator';

export class SubscribeCompanyDto {
  @IsString()
  @IsNotEmpty()
  planCode!: string;

  @IsEnum(BillingCycle)
  billingCycle!: BillingCycle;
}
