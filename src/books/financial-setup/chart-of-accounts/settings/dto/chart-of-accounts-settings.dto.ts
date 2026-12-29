import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ChartAccountType } from '#gr8neo/prisma/books';
import {
  ChartAccountCodeModes,
  ChartAccountCodeSeparators,
  ChartAccountNumberingSteps,
  type ChartAccountCodeMode,
  type ChartAccountCodeSeparator,
} from '../chart-code-settings';

export { ChartAccountCodeModes, type ChartAccountCodeMode } from '../chart-code-settings';

export class SegmentDigitsDto {
  @ApiProperty({ minimum: 1, maximum: 2 })
  @IsInt()
  @Min(1)
  @Max(2)
  MAJOR!: number;

  @ApiProperty({ minimum: 1, maximum: 4 })
  @IsInt()
  @Min(1)
  @Max(4)
  SUB1!: number;

  @ApiProperty({ minimum: 0, maximum: 4, description: '0 = level not used.' })
  @IsInt()
  @Min(0)
  @Max(4)
  SUB2!: number;

  @ApiProperty({ minimum: 0, maximum: 4, description: '0 = level not used.' })
  @IsInt()
  @Min(0)
  @Max(4)
  SUB3!: number;

  @ApiProperty({ minimum: 1, maximum: 5 })
  @IsInt()
  @Min(1)
  @Max(5)
  SPECIFIC!: number;
}

export class TypePrefixesDto {
  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(99, { each: true })
  ASSET!: number[];

  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(99, { each: true })
  LIABILITY!: number[];

  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(99, { each: true })
  EQUITY!: number[];

  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(99, { each: true })
  REVENUE!: number[];

  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(99, { each: true })
  EXPENSE!: number[];
}

export class ChartAccountSubGroupDto {
  @ApiProperty({ enum: ChartAccountType })
  @IsEnum(ChartAccountType)
  accountType!: ChartAccountType;

  @ApiProperty({ maxLength: 100 })
  @IsString()
  @MaxLength(100)
  name!: string;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  from!: number;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  to!: number;
}

const CodePatternDescription = 'CUSTOM only: masks for this level, 9 = digit, A = letter, other characters as typed.';

export class ChartCodePatternsDto {
  @ApiPropertyOptional({ type: [String], description: CodePatternDescription })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(20, { each: true })
  MAJOR?: string[];

  @ApiPropertyOptional({ type: [String], description: CodePatternDescription })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(20, { each: true })
  SUB1?: string[];

  @ApiPropertyOptional({ type: [String], description: CodePatternDescription })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(20, { each: true })
  SUB2?: string[];

  @ApiPropertyOptional({ type: [String], description: CodePatternDescription })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(20, { each: true })
  SUB3?: string[];

  @ApiPropertyOptional({ type: [String], description: CodePatternDescription })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsString({ each: true })
  @MaxLength(20, { each: true })
  SPECIFIC?: string[];
}

export class SaveChartOfAccountsSettingsDto {
  @ApiProperty({
    enum: ChartAccountCodeModes,
    description: 'STRUCTURED: codes follow the format below. CUSTOM: users type any code (uploaded charts).',
  })
  @IsIn(ChartAccountCodeModes)
  codeMode!: ChartAccountCodeMode;

  @ApiProperty({ type: () => SegmentDigitsDto })
  @ValidateNested()
  @Type(() => SegmentDigitsDto)
  segmentDigits!: SegmentDigitsDto;

  @ApiProperty({ type: () => TypePrefixesDto })
  @ValidateNested()
  @Type(() => TypePrefixesDto)
  typePrefixes!: TypePrefixesDto;

  @ApiProperty({ type: () => [ChartAccountSubGroupDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @ArrayMaxSize(100)
  @Type(() => ChartAccountSubGroupDto)
  subGroups!: ChartAccountSubGroupDto[];

  @ApiProperty({ enum: ChartAccountCodeSeparators, description: 'Display only; codes are stored without it.' })
  @IsIn(ChartAccountCodeSeparators)
  separator!: ChartAccountCodeSeparator;

  @ApiProperty({ description: 'When true, users may edit the suggested code. The code is still validated.' })
  @IsBoolean()
  allowCodeOverride!: boolean;

  @ApiProperty({ enum: ChartAccountNumberingSteps })
  @IsIn(ChartAccountNumberingSteps)
  numberingStep!: number;

  @ApiProperty({ description: 'True: use the first free number. False: number after the highest code at that level.' })
  @IsBoolean()
  reuseGaps!: boolean;

  @ApiPropertyOptional({ type: () => ChartCodePatternsDto, description: 'CUSTOM only. Empty: users type any code.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ChartCodePatternsDto)
  codePatterns?: ChartCodePatternsDto;
}

export class ChartOfAccountsSettingsResponseDto extends SaveChartOfAccountsSettingsDto {}

export class SaveChartOfAccountsSettingsResponseDto {
  @ApiProperty({ type: () => ChartOfAccountsSettingsResponseDto })
  chartOfAccounts!: ChartOfAccountsSettingsResponseDto;
}
