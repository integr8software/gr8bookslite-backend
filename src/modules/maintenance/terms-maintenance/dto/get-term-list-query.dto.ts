import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { TermDateMode, TermStatus, TermType } from '@prisma/client';
import { toOptionalInt } from '../../../../common/utils/dto-transform.util';

export const TermSortFields = ['name', 'termType', 'dateMode', 'period', 'status', 'createdAt', 'updatedAt'] as const;
export type TermSortField = (typeof TermSortFields)[number];

export class GetTermListQueryDto {
  @ApiPropertyOptional({ description: 'Search term name or description', maxLength: 120, example: 'Net 30' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: TermType, description: 'Term type filter', example: TermType.CREDIT })
  @IsOptional()
  @IsEnum(TermType)
  termType?: TermType;

  @ApiPropertyOptional({ enum: TermDateMode, description: 'Term date mode filter', example: TermDateMode.DAY })
  @IsOptional()
  @IsEnum(TermDateMode)
  dateMode?: TermDateMode;

  @ApiPropertyOptional({ enum: TermStatus, description: 'Term status filter', example: TermStatus.ACTIVE })
  @IsOptional()
  @IsEnum(TermStatus)
  status?: TermStatus;

  @ApiPropertyOptional({ description: 'Page number', minimum: 1, default: 1, example: 1 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ description: 'Items per page', minimum: 1, maximum: 500, default: 50, example: 50 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @ApiPropertyOptional({
    enum: TermSortFields,
    description: 'Sort field',
    example: 'name',
    default: 'name',
  })
  @IsOptional()
  @IsIn(TermSortFields)
  sortBy?: TermSortField;

  @ApiPropertyOptional({
    enum: ['asc', 'desc'],
    description: 'Sort direction',
    example: 'asc',
    default: 'asc',
  })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortDirection?: 'asc' | 'desc';
}
