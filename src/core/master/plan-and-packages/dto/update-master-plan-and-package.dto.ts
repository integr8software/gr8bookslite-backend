import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { SubscriptionPlanStatus } from '#gr8neo/prisma/core';
import { CreateMasterPlanAndPackageDto } from './create-master-plan-and-package.dto';

export class UpdateMasterPlanAndPackageDto extends PartialType(CreateMasterPlanAndPackageDto) {}

export class UpdateMasterPlanAndPackageStatusDto {
  @ApiPropertyOptional({ enum: SubscriptionPlanStatus })
  @IsOptional()
  @IsEnum(SubscriptionPlanStatus)
  status?: SubscriptionPlanStatus;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
