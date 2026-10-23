import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ChartAccountStatus, DefaultAccountTemplateType, ServiceAccountSetupMode } from '#gr8neo/prisma/books';
import { toOptionalInt } from '../../../../common/utils/dto-transform.util';

const DisbursementTypeSortFields = ['name', 'description', 'type', 'status', 'createdAt', 'updatedAt'] as const;
const SortDirections = ['asc', 'desc'] as const;

export class GetDisbursementTypeDto {
  @ApiPropertyOptional({ description: 'Search across disbursement type name, description, or generated account', maxLength: 120, example: 'supplies' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ description: 'Default account type filter', enum: DefaultAccountTemplateType, example: DefaultAccountTemplateType.EXPENSE })
  @IsOptional()
  @IsEnum(DefaultAccountTemplateType)
  type?: DefaultAccountTemplateType;

  @ApiPropertyOptional({ description: 'Disbursement type status filter', enum: ChartAccountStatus, example: ChartAccountStatus.ACTIVE })
  @IsOptional()
  @IsEnum(ChartAccountStatus)
  status?: ChartAccountStatus;

  @ApiPropertyOptional({ description: 'Account setup mode filter', enum: ServiceAccountSetupMode, example: ServiceAccountSetupMode.AUTO })
  @IsOptional()
  @IsEnum(ServiceAccountSetupMode)
  accountSetupMode?: ServiceAccountSetupMode;

  @ApiPropertyOptional({ description: 'Page number', minimum: 1, default: 1, example: 1 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: 'Items per page', minimum: 1, maximum: 500, default: 50, example: 10 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @ApiPropertyOptional({ description: 'Field to sort by', enum: DisbursementTypeSortFields, default: 'name', example: 'name' })
  @IsOptional()
  @IsIn(DisbursementTypeSortFields)
  sortBy?: 'name' | 'description' | 'type' | 'status' | 'createdAt' | 'updatedAt';

  @ApiPropertyOptional({ description: 'Sort direction', enum: SortDirections, default: 'asc', example: 'asc' })
  @IsOptional()
  @IsIn(SortDirections)
  sortDirection?: 'asc' | 'desc';
}
