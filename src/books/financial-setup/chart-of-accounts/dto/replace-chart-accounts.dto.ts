import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';

export class ReplacementChartAccountRowDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  accountCode!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(250)
  accountTitle!: string;

  @ApiProperty({ enum: ChartAccountLevel })
  @IsEnum(ChartAccountLevel)
  accountLevel!: ChartAccountLevel;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  parentRowIndex?: number | null;

  @ApiProperty({ enum: ChartAccountType })
  @IsEnum(ChartAccountType)
  accountType!: ChartAccountType;

  @ApiProperty({ enum: AccountNature })
  @IsEnum(AccountNature)
  accountNature!: AccountNature;

  @ApiProperty()
  @IsString()
  @MaxLength(250)
  statementSection!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(250)
  reportAlias?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ enum: ChartAccountStatus })
  @IsEnum(ChartAccountStatus)
  status!: ChartAccountStatus;

  @ApiProperty()
  @IsBoolean()
  isPostingAccount!: boolean;

  @ApiProperty()
  @IsBoolean()
  showTotal!: boolean;
}

export class ReplaceChartAccountsDto {
  @ApiProperty({ type: [ReplacementChartAccountRowDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => ReplacementChartAccountRowDto)
  rows!: ReplacementChartAccountRowDto[];
}
