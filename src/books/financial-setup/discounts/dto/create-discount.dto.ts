import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNumber, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { DiscountStatus, DiscountType, DiscountValueType } from '#gr8neo/prisma/books';

export class CreateDiscountDto {
  @ApiProperty({ maxLength: 150 })
  @IsString()
  @MaxLength(150)
  name!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ enum: DiscountType })
  @IsEnum(DiscountType)
  type!: DiscountType;

  @ApiProperty({ enum: DiscountValueType })
  @IsEnum(DiscountValueType)
  valueType!: DiscountValueType;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  value!: number;

  @ApiPropertyOptional({ enum: DiscountStatus })
  @IsOptional()
  @IsEnum(DiscountStatus)
  status?: DiscountStatus;

  /**
   * An existing posting account to use instead of the generated "<Type> Discount - <name>" account (Accounting Setup, decision
   * 2026-12-16). It must be active and of the discount group's account type. Omitted: the account is found or created as before.
   */
  @ApiPropertyOptional({ description: 'Existing chart account id; omitted: the generated account is used.' })
  @IsOptional()
  @IsString()
  @Matches(/^\d+$/)
  chartAccountId?: string;
}
