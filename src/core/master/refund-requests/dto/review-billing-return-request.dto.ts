import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BillingReturnRequestStatus } from '#gr8neo/prisma/core';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class ListBillingReturnRequestsQueryDto {
  @ApiPropertyOptional({ enum: BillingReturnRequestStatus })
  @IsOptional()
  @IsEnum(BillingReturnRequestStatus)
  status?: BillingReturnRequestStatus;
}

export class ApproveBillingReturnRequestDto {
  @ApiProperty({ description: 'Amount to refund, in centavos.' })
  @IsInt()
  @Min(1)
  amountInCents!: number;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reviewNotes?: string;
}

export class RejectBillingReturnRequestDto {
  @ApiProperty({ maxLength: 255 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reviewNotes!: string;
}
