import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BillingRefundReason, BillingReturnTargetType } from '#gr8neo/prisma/core';
import { IsEnum, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CreateBillingReturnRequestDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  paymentAttemptId!: number;

  @ApiProperty({ enum: BillingReturnTargetType })
  @IsEnum(BillingReturnTargetType)
  targetType!: BillingReturnTargetType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  targetUserId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  targetUnitId?: number;

  @ApiProperty({ enum: BillingRefundReason })
  @IsEnum(BillingRefundReason)
  reason!: BillingRefundReason;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}
