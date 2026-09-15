import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { toOptionalInt } from '../../../../common/utils/dto-transform.util';

export const CreditMemoStatusInputValues = ['DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED'] as const;

function toOptionalNumber(value: unknown) {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  return Number(value);
}

export class GetCreditMemoListQueryDto {
  @ApiPropertyOptional({ example: 'CM-2026', description: 'Search keyword' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ example: 1, description: 'Branch unit ID' })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiPropertyOptional({ enum: CreditMemoStatusInputValues, description: 'Credit memo status' })
  @IsOptional()
  @IsIn(CreditMemoStatusInputValues)
  status?: (typeof CreditMemoStatusInputValues)[number];

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Document date from' })
  @IsOptional()
  @IsDateString()
  documentDateFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Document date to' })
  @IsOptional()
  @IsDateString()
  documentDateTo?: string;

  @ApiPropertyOptional({ example: 0, description: 'Minimum amount' })
  @IsOptional()
  @Transform(({ value }) => toOptionalNumber(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  amountFrom?: number;

  @ApiPropertyOptional({ example: 100000, description: 'Maximum amount' })
  @IsOptional()
  @Transform(({ value }) => toOptionalNumber(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  amountTo?: number;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1, description: 'Page number' })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 20, default: 20, minimum: 1, maximum: 500, description: 'Page limit' })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @ApiPropertyOptional({
    enum: ['transactionNo', 'documentDate', 'partyNameSnapshot', 'totalAmount', 'status', 'createdAt', 'updatedAt'],
    example: 'createdAt',
    description: 'Sort field',
  })
  @IsOptional()
  @IsIn(['transactionNo', 'documentDate', 'partyNameSnapshot', 'totalAmount', 'status', 'createdAt', 'updatedAt'])
  sortBy?: 'transactionNo' | 'documentDate' | 'partyNameSnapshot' | 'totalAmount' | 'status' | 'createdAt' | 'updatedAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], example: 'desc', description: 'Sort direction' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortDirection?: 'asc' | 'desc';
}
