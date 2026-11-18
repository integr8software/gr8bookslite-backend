import { ApiProperty } from '@nestjs/swagger';
import { SubscriptionPlanStatus, SubscriptionUsageMetric } from '#gr8neo/prisma/core';

export class MasterAddOnModuleResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  system!: string;
}

export class MasterAddOnResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty()
  currency!: string;

  @ApiProperty({ enum: SubscriptionPlanStatus })
  status!: SubscriptionPlanStatus;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({
    enum: SubscriptionUsageMetric,
    nullable: true,
    description: 'BRANCH, SATELLITE or USER for the built-in usage add-ons; null for module add-ons.',
  })
  usageMetric!: SubscriptionUsageMetric | null;

  @ApiProperty()
  monthlyPriceInCents!: number;

  @ApiProperty()
  yearlyPriceInCents!: number;

  @ApiProperty({ type: () => [MasterAddOnModuleResponseDto] })
  modules!: MasterAddOnModuleResponseDto[];

  @ApiProperty()
  subscribedCompanyCount!: number;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class MasterAddOnsResponseDto {
  @ApiProperty({ type: () => [MasterAddOnResponseDto], description: 'Built-in Branch, Satellite and User add-ons.' })
  usageAddOns!: MasterAddOnResponseDto[];

  @ApiProperty({ type: () => [MasterAddOnResponseDto], description: 'Module add-ons.' })
  addOns!: MasterAddOnResponseDto[];
}

export class MasterAddOnMutationResponseDto {
  @ApiProperty()
  message!: string;

  @ApiProperty({ type: () => MasterAddOnResponseDto })
  addOn!: MasterAddOnResponseDto;
}

export class MasterAddOnCompanyGrantResponseDto {
  @ApiProperty()
  message!: string;

  @ApiProperty()
  companyId!: number;

  @ApiProperty()
  addOnId!: number;
}
