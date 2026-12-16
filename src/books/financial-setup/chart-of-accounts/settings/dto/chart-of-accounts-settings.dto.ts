import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { ChartAccountType } from '#gr8neo/prisma/books';
import {
  ChartAccountCodeModes,
  ChartAccountCodeSeparators,
  ChartAccountNumberingSteps,
  type ChartAccountCodeMode,
  type ChartAccountCodeSeparator,
} from '../chart-code-settings';

export { ChartAccountCodeModes, type ChartAccountCodeMode } from '../chart-code-settings';

/** Digits per level. Limits per level are checked in `assertValidCodeSettings`. */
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

/** The Major Account numbers each account type may use. */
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

/** A named range of Sub Account 1 numbers under one account type, e.g. Current Assets 1-9. */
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
}

export class ChartOfAccountsSettingsResponseDto extends SaveChartOfAccountsSettingsDto {}

export class SaveChartOfAccountsSettingsResponseDto {
  @ApiProperty({ type: () => ChartOfAccountsSettingsResponseDto })
  chartOfAccounts!: ChartOfAccountsSettingsResponseDto;
}
