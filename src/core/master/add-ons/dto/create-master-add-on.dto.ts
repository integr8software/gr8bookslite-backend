import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayNotEmpty, IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { SubscriptionPlanStatus } from '#gr8neo/prisma/core';

export class CreateMasterAddOnDto {
  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  code?: string;

  @ApiProperty({ type: String, minLength: 3 })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ApiProperty({ enum: SubscriptionPlanStatus })
  @IsEnum(SubscriptionPlanStatus)
  status!: SubscriptionPlanStatus;

  @ApiProperty({ minimum: 0, type: Number })
  @IsInt()
  @Min(0)
  monthlyPriceInCents!: number;

  @ApiProperty({ minimum: 0, type: Number })
  @IsInt()
  @Min(0)
  yearlyPriceInCents!: number;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  moduleCodes!: string[];
}

export class UpdateMasterAddOnStatusDto {
  @ApiPropertyOptional({ enum: SubscriptionPlanStatus })
  @IsOptional()
  @IsEnum(SubscriptionPlanStatus)
  status?: SubscriptionPlanStatus;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
