import { BillingRefundReason } from '#gr8neo/prisma/core';
import { IsEnum, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CreateBillingRefundDto {
  @IsInt()
  @Min(1)
  amountInCents!: number;

  @IsEnum(BillingRefundReason)
  reason!: BillingRefundReason;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}
