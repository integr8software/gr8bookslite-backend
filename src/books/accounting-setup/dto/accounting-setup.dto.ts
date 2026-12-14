import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsObject, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { AccountDefaultMappingDto } from '../../financial-setup/account-defaults/dto/account-defaults.dto';
import { ChartAccountImportMaxRows } from '../utils/chart-account-import.util';
import { UploadedRecordLimit } from '../utils/accounting-setup-recommendations.util';
import { WorkbookSheetKinds, type WorkbookSheetKind } from '../utils/workbook-mapping.util';
import { ChartGroupCodeModes } from '../utils/chart-workbook-transform.util';
import { StandardRecordGroups, type StandardRecordGroup } from '../utils/standard-accounting.seed';

export const AccountingSetupStatuses = ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETE'] as const;
export type AccountingSetupStatus = (typeof AccountingSetupStatuses)[number];
export const AccountingSetupPaths = ['STANDARD', 'OWN'] as const;
export type AccountingSetupPath = (typeof AccountingSetupPaths)[number];

export class AccountingSetupStatusResponseDto {
  @ApiProperty({ enum: AccountingSetupStatuses })
  status!: AccountingSetupStatus;
  /** The chart the company chose while setup is open; null when setup is not open. */
  @ApiProperty({ enum: AccountingSetupPaths, nullable: true })
  setupPath!: AccountingSetupPath | null;
  chartAccountCount!: number;
  @ApiProperty({ type: [String] })
  missingRoles!: string[];
  /** The user may run Accounting Setup (Chart of Accounts create permission). */
  canSetUp!: boolean;
}

/** One spreadsheet row; yes/no cells arrive as text or booleans. */
export class ChartAccountImportRowDto {
  @IsInt()
  @Min(1)
  rowNumber!: number;

  @IsOptional() @IsString() @MaxLength(50) accountCode?: string;
  @IsOptional() @IsString() @MaxLength(300) accountTitle?: string;
  @IsOptional() @IsString() @MaxLength(50) parentAccountCode?: string;
  @IsOptional() @IsString() @MaxLength(20) accountLevel?: string;
  @IsOptional() @IsString() @MaxLength(20) accountType?: string;
  @IsOptional() @IsString() @MaxLength(20) accountNature?: string;
  @IsOptional() @IsString() @MaxLength(250) statementSection?: string;
  @ApiPropertyOptional({ oneOf: [{ type: 'string' }, { type: 'boolean' }] })
  @IsOptional()
  isPostingAccount?: string | boolean;
  @ApiPropertyOptional({ oneOf: [{ type: 'string' }, { type: 'boolean' }] })
  @IsOptional()
  contraAccount?: string | boolean;
  @ApiPropertyOptional({ oneOf: [{ type: 'string' }, { type: 'boolean' }] })
  @IsOptional()
  showTotal?: string | boolean;
  @ApiPropertyOptional({ description: 'ACTIVE or INACTIVE. Blank: ACTIVE.' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  status?: string;
}

export class ImportChartOfAccountsDto {
  @ApiProperty({ type: [ChartAccountImportRowDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ChartAccountImportMaxRows)
  @ValidateNested({ each: true })
  @Type(() => ChartAccountImportRowDto)
  rows!: ChartAccountImportRowDto[];
}

export class ChartAccountImportFailureDto {
  row!: number;
  message!: string;
}

export class ImportChartOfAccountsResponseDto {
  importedCount!: number;
  @ApiProperty({ type: [ChartAccountImportFailureDto] })
  failures!: ChartAccountImportFailureDto[];
}

const NumericId = /^\d+$/;

export class SetupDisbursementTypeDto {
  @IsString() @MaxLength(250) name!: string;
  @IsString() @Matches(NumericId) expenseCoaId!: string;
}

export class SetupRevenueRecordDto {
  @IsString() @MaxLength(250) name!: string;
  @IsString() @Matches(NumericId) revenueCoaId!: string;
}

export class SetupRecordsDto {
  @ApiProperty({ type: [SetupDisbursementTypeDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SetupDisbursementTypeDto)
  disbursementTypes!: SetupDisbursementTypeDto[];

  @ApiProperty({ type: [SetupRevenueRecordDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SetupRevenueRecordDto)
  collectionTypes!: SetupRevenueRecordDto[];

  @ApiProperty({ type: [SetupRevenueRecordDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SetupRevenueRecordDto)
  services!: SetupRevenueRecordDto[];
}

export class AccountingSetupRecommendationsResponseDto {
  @ApiProperty({ enum: ['AI', 'GROUPS'] })
  source!: 'AI' | 'GROUPS';
  @ApiProperty({ type: [AccountDefaultMappingDto] })
  mappings!: AccountDefaultMappingDto[];
  records!: SetupRecordsDto;
}

/** A standard default record the user unticked on the review step. */
export class StandardRecordExclusionDto {
  @ApiProperty({ enum: StandardRecordGroups })
  @IsIn(StandardRecordGroups)
  group!: StandardRecordGroup;

  @ApiProperty()
  @IsString()
  @MaxLength(200)
  name!: string;
}

export class CompleteAccountingSetupDto {
  @ApiProperty({ type: [AccountDefaultMappingDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => AccountDefaultMappingDto)
  mappings!: AccountDefaultMappingDto[];

  @ValidateNested()
  @Type(() => SetupRecordsDto)
  records!: SetupRecordsDto;

  /** Standard chart only: the default record groups to seed. */
  @ApiPropertyOptional({ enum: StandardRecordGroups, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(StandardRecordGroups.length)
  @IsIn(StandardRecordGroups, { each: true })
  standardRecordGroups?: StandardRecordGroup[];

  /** Standard chart only: default records of the chosen groups to leave out. */
  @ApiPropertyOptional({ type: [StandardRecordExclusionDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StandardRecordExclusionDto)
  excludedStandardRecords?: StandardRecordExclusionDto[];
}

/** The setup wizard's unsaved work; stored as-is and only read back by the wizard. */
export class SaveAccountingSetupDraftDto {
  @ApiProperty({ type: 'object', additionalProperties: true })
  @IsObject()
  draft!: Record<string, unknown>;
}

export class AccountingSetupDraftResponseDto {
  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true })
  draft!: Record<string, unknown> | null;
  @ApiProperty({ type: String, nullable: true })
  savedAt!: string | null;
}

export class StandardRecordGroupDto {
  @ApiProperty({ enum: StandardRecordGroups })
  group!: StandardRecordGroup;
  @ApiProperty({ type: [String] })
  names!: string[];
}

export class SetupRecordFailureDto {
  name!: string;
  message!: string;
}

export class CompleteAccountingSetupResponseDto {
  message!: string;
  createdCount!: number;
  @ApiProperty({ type: [SetupRecordFailureDto] })
  recordFailures!: SetupRecordFailureDto[];
  status!: AccountingSetupStatusResponseDto;
}

/** Headers, a few rows and each column's distinct values (when few) of one worksheet. Cells are coerced to text by the service. */
export class WorkbookSheetSampleDto {
  @IsString() @MaxLength(100) name!: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  headers!: string[];

  @ApiProperty({ type: 'array', items: { type: 'array', items: { type: 'string' } } })
  @IsArray()
  @ArrayMaxSize(5)
  sampleRows!: string[][];

  @ApiProperty({ type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } })
  @IsObject()
  distinctValues!: Record<string, string[]>;
}

export class AnalyzeWorkbookDto {
  @ApiProperty({ type: [WorkbookSheetSampleDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => WorkbookSheetSampleDto)
  sheets!: WorkbookSheetSampleDto[];
}

export class WorkbookSheetMappingDto {
  @IsString() @MaxLength(100) name!: string;

  @ApiProperty({ enum: WorkbookSheetKinds })
  @IsIn(WorkbookSheetKinds)
  kind!: WorkbookSheetKind;

  /** Our field name to the sheet header that holds it. */
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  @IsObject()
  columns!: Record<string, string>;

  /** Our field name to a map of file value to our value. */
  @ApiProperty({ type: 'object', additionalProperties: { type: 'object', additionalProperties: { type: 'string' } } })
  @IsObject()
  values!: Record<string, Record<string, string>>;
}

export class AnalyzeWorkbookResponseDto {
  @ApiProperty({ enum: ['AI', 'HEADERS'] })
  source!: 'AI' | 'HEADERS';
  @ApiProperty({ type: [WorkbookSheetMappingDto] })
  sheets!: WorkbookSheetMappingDto[];
}

export class WorkbookRowDto {
  @IsInt()
  @Min(1)
  rowNumber!: number;

  /** Sheet header to cell text. */
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  @IsObject()
  cells!: Record<string, string>;
}

/** How Sub Account 1 groups added under a Major are named and coded. */
export class ChartGroupOptionsDto {
  @ApiProperty({ description: '{title} is replaced by the major account title.' })
  @IsString()
  @MaxLength(100)
  titleTemplate!: string;

  @ApiProperty({ enum: ChartGroupCodeModes })
  @IsIn(ChartGroupCodeModes)
  codeMode!: (typeof ChartGroupCodeModes)[number];

  @IsString()
  @MaxLength(10)
  codeSuffix!: string;
}

export class PreviewChartWorkbookDto {
  @ApiProperty({ type: [WorkbookRowDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(ChartAccountImportMaxRows)
  @ValidateNested({ each: true })
  @Type(() => WorkbookRowDto)
  rows!: WorkbookRowDto[];

  @ValidateNested()
  @Type(() => WorkbookSheetMappingDto)
  mapping!: WorkbookSheetMappingDto;

  @ApiPropertyOptional({ type: ChartGroupOptionsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ChartGroupOptionsDto)
  groups?: ChartGroupOptionsDto;
}

export class PreviewChartWorkbookResponseDto {
  @ApiProperty({ type: [ChartAccountImportRowDto] })
  rows!: ChartAccountImportRowDto[];
  /** Rows of Sub Account 1 groups the preview added; they are not in the file. */
  @ApiProperty({ type: [Number] })
  addedRowNumbers!: number[];
  @ApiProperty({ type: [ChartAccountImportFailureDto] })
  failures!: ChartAccountImportFailureDto[];
}

export class AnalyzeSetupRecordsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  headers!: string[];

  @ApiProperty({ type: 'array', items: { type: 'array', items: { type: 'string' } } })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(UploadedRecordLimit)
  rows!: string[][];
}
