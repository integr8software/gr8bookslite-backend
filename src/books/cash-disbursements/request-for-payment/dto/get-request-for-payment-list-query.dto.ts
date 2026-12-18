import { ApiPropertyOptional } from '@nestjs/swagger';
import { RequestForPaymentStatus } from '#gr8neo/prisma/books';
import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsNumber, IsOptional, IsString, Matches, Min } from 'class-validator';

export class GetRequestForPaymentListQueryDto {
  @ApiPropertyOptional({ default: 1, example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 10, example: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  limit?: number;

  @ApiPropertyOptional({ example: 'RFP-2026' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: RequestForPaymentStatus })
  @IsOptional()
  @IsEnum(RequestForPaymentStatus)
  status?: RequestForPaymentStatus;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  amountFrom?: number;

  @ApiPropertyOptional({ example: 50000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  amountTo?: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  branchUnitId?: number;

  @ApiPropertyOptional({ description: 'Only requests with a line copied from this AP Voucher', example: '1' })
  @IsOptional()
  @Matches(/^\d{1,18}$/)
  sourceApvId?: string;

  @ApiPropertyOptional({ description: 'Only requests with a line copied from this Purchase Order', example: '1' })
  @IsOptional()
  @Matches(/^\d{1,18}$/)
  sourcePurchaseOrderId?: string;
}
