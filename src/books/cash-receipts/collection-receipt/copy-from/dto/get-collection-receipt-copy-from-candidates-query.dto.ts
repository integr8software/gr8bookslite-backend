import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { toOptionalInt } from '../../../../../common/utils/dto-transform.util';

const BillingSourceValues = ['billing', 'billing-invoice', 'billing-statement', 'sales-invoice', 'service-invoice'] as const;
export type CollectionReceiptBillingSource = (typeof BillingSourceValues)[number];

export class GetCollectionReceiptCopyFromCandidatesQueryDto {
  @ApiProperty({ enum: BillingSourceValues, example: 'billing' })
  @IsIn(BillingSourceValues)
  source: CollectionReceiptBillingSource;

  @ApiPropertyOptional({ example: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiPropertyOptional({ example: '1', maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  partyId?: string;

  @ApiPropertyOptional({ example: 'CUST-001', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  partyCode?: string;

  @ApiPropertyOptional({ example: 'Contoso', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ example: '125', description: 'Sales Invoice ID for the workflow link', maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  sourceId?: string;

  @ApiPropertyOptional({ example: 1, minimum: 1 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 100, minimum: 1, maximum: 500 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}
