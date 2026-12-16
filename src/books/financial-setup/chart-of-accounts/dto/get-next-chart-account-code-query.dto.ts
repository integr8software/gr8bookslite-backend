import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ChartAccountLevel, ChartAccountType } from '#gr8neo/prisma/books';
import { normalizeOptionalQueryString } from '../../../../common/utils/dto-transform.util';

export class GetNextChartAccountCodeQueryDto {
  @IsOptional()
  @Transform(({ value }) => normalizeOptionalQueryString(value))
  parentAccountId?: string;

  @IsEnum(ChartAccountLevel)
  accountLevel!: ChartAccountLevel;

  @ApiPropertyOptional({ enum: ChartAccountType, description: 'Needed for a Major Account; a child uses its parent type.' })
  @IsOptional()
  @Transform(({ value }) => normalizeOptionalQueryString(value))
  @IsEnum(ChartAccountType)
  accountType?: ChartAccountType;

  @ApiPropertyOptional({ maxLength: 100, description: 'Sub Account 1 only: the Module Settings sub-group to number in.' })
  @IsOptional()
  @Transform(({ value }) => normalizeOptionalQueryString(value))
  @IsString()
  @MaxLength(100)
  subGroupName?: string;
}
