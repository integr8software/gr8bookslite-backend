import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { normalizeOptionalQueryString } from '../../../../common/utils/dto-transform.util';

export class CreateChartAccountDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => normalizeOptionalQueryString(value))
  parentAccountId?: string;

  @ApiProperty({ enum: ChartAccountLevel })
  @IsEnum(ChartAccountLevel)
  accountLevel!: ChartAccountLevel;

  @ApiPropertyOptional({
    maxLength: 20,
    description: 'Used when Module Settings sets codes to CUSTOM, or allows overriding the suggested code. Ignored otherwise.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  accountCode?: string;

  @ApiProperty({ maxLength: 250 })
  @IsString()
  @MaxLength(250)
  accountTitle!: string;

  @ApiProperty({ enum: ChartAccountType })
  @IsEnum(ChartAccountType)
  accountType!: ChartAccountType;

  @ApiProperty({ enum: AccountNature })
  @IsEnum(AccountNature)
  accountNature!: AccountNature;

  @ApiPropertyOptional({ maxLength: 100, description: 'Sub Account 1 only: the Module Settings sub-group to number in. Not stored.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  subGroupName?: string;

  @ApiPropertyOptional({ oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] })
  @IsOptional()
  @Transform(({ value }) => normalizeAccountGroupInput(value))
  accountGroup?: string | string[];

  @ApiProperty({ maxLength: 250 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  statementSection!: string;

  @ApiPropertyOptional({ maxLength: 250 })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  reportAlias?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPostingAccount?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  withSubsidiary?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  contraAccount?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  showTotal?: boolean;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  orderNo?: number;

  @ApiPropertyOptional({ maxLength: 10 })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  currencyCode?: string;

  @ApiPropertyOptional({ enum: ChartAccountStatus })
  @IsOptional()
  @IsEnum(ChartAccountStatus)
  status?: ChartAccountStatus;
}

function normalizeAccountGroupInput(value: unknown) {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => (typeof item === 'string' ? [item.trim()] : [])).filter(Boolean);
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }

  return undefined;
}
