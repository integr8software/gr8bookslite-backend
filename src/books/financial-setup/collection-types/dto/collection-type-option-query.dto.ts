import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { ChartAccountStatus } from '#gr8neo/prisma/books';

export class CollectionTypeOptionQueryDto {
  @ApiPropertyOptional({ description: 'Include sales services and disbursement types for receipt collection rows', type: Boolean })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : value === true || value === 'true'))
  @IsBoolean()
  includeReceiptTypes?: boolean;

  @ApiPropertyOptional({ description: 'Search across collection type name, description, or generated revenue account', maxLength: 120, example: 'tuition' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ description: 'Collection type status filter', enum: ChartAccountStatus, example: ChartAccountStatus.ACTIVE })
  @IsOptional()
  @IsEnum(ChartAccountStatus)
  status?: ChartAccountStatus;
}
