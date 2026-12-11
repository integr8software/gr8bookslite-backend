import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { VehicleTypeStatus } from '#gr8neo/prisma/books';
import { toOptionalInt } from '../../../../common/utils/dto-transform.util';

export const VehicleTypeSortFields = ['code', 'name', 'status', 'createdAt', 'updatedAt'] as const;
export type VehicleTypeSortField = (typeof VehicleTypeSortFields)[number];

export class GetVehicleTypeListQueryDto {
  @ApiPropertyOptional({ description: 'Search vehicle plate no., type name, or description', maxLength: 120, example: 'van' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: VehicleTypeStatus, description: 'Vehicle type status filter' })
  @IsOptional()
  @IsEnum(VehicleTypeStatus)
  status?: VehicleTypeStatus;

  @ApiPropertyOptional({ description: 'Page number', minimum: 1, default: 1 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: 'Items per page', minimum: 1, maximum: 500, default: 50 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @ApiPropertyOptional({ enum: VehicleTypeSortFields, default: 'code' })
  @IsOptional()
  @IsIn(VehicleTypeSortFields)
  sortBy?: VehicleTypeSortField;

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortDirection?: 'asc' | 'desc';
}
