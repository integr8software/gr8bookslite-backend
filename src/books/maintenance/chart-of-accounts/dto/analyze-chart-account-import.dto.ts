import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, MaxLength } from 'class-validator';

export const ChartAccountImportFields = [
  'accountName',
  'sourceAccountCode',
  'accountLevel',
  'parentAccount',
  'accountType',
  'normalBalance',
  'statementSection',
  'description',
  'reportAlias',
  'status',
  'isPostingAccount',
  'showInReports',
  'bankName',
  'bankAccountNumber',
  'bankAccountType',
  'currency',
  'branch',
  'currencyExchangeRate',
] as const;
export type ChartAccountImportField = (typeof ChartAccountImportFields)[number];

export class AnalyzeChartAccountImportDto {
  @ApiProperty({ type: [String], description: 'Source headers only; account rows are not sent to AI.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  headers!: string[];
}

export class AnalyzeChartAccountImportResponseDto {
  @ApiProperty({ enum: ['ai', 'rules'] })
  assistance!: 'ai' | 'rules';

  @ApiProperty({ type: [String], nullable: true })
  mapping!: (ChartAccountImportField | null)[];
}
