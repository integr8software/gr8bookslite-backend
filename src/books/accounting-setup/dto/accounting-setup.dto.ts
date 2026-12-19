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
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DiscountType, DiscountValueType } from '#gr8neo/prisma/books';
import { MemoKind } from '../../financial-setup/credit-debit-types/dto/credit-debit-types.dto';
import { AccountDefaultMappingDto } from '../../financial-setup/account-defaults/dto/account-defaults.dto';
import { ChartAccountImportMaxRows } from '../utils/chart-account-import.util';
import { SetupRecordKinds, UploadedRecordLimit, type SetupRecordKind } from '../utils/accounting-setup-recommendations.util';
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
  @IsOptional() @IsString() @MaxLength(250) reportAlias?: string;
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
  @ApiPropertyOptional({ description: 'True when the code does not fit the structured code format in Module Settings.' })
  codeFormat?: boolean;
}

export class ImportChartOfAccountsResponseDto {
  importedCount!: number;
  @ApiProperty({ type: [ChartAccountImportFailureDto] })
  failures!: ChartAccountImportFailureDto[];
}

const NumericId = /^\d+$/;

export class SetupDisbursementTypeDto {
  /** Stable row id from the wizard; Finish records each row's result under it so a retry never creates it twice. */
  @IsOptional() @IsString() @MaxLength(100) key?: string;
  @IsString() @MaxLength(250) name!: string;
  @IsString() @Matches(NumericId) expenseCoaId!: string;
}

export class SetupRevenueRecordDto {
  /** Stable row id from the wizard; Finish records each row's result under it so a retry never creates it twice. */
  @IsOptional() @IsString() @MaxLength(100) key?: string;
  @IsString() @MaxLength(250) name!: string;
  @IsString() @Matches(NumericId) revenueCoaId!: string;
}

export class SetupCashAdvanceTypeDto {
  /** Stable row id from the wizard; Finish records each row's result under it so a retry never creates it twice. */
  @IsOptional() @IsString() @MaxLength(100) key?: string;
  @IsString() @IsNotEmpty() @MaxLength(250) name!: string;
  @IsString() @Matches(NumericId) advanceAccountId!: string;
}

export class SetupDiscountDto {
  /** Stable row id from the wizard; Finish records each row's result under it so a retry never creates it twice. */
  @IsOptional() @IsString() @MaxLength(100) key?: string;
  @IsString() @IsNotEmpty() @MaxLength(250) name!: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @ApiProperty({ enum: DiscountType }) @IsEnum(DiscountType) type!: DiscountType;
  @ApiProperty({ enum: DiscountValueType }) @IsEnum(DiscountValueType) valueType!: DiscountValueType;
  @IsNumber() @Min(0) value!: number;
  /** An existing account picked in the wizard; omitted: the Discounts module creates its "<Type> Discount - <name>" account. */
  @IsOptional() @IsString() @Matches(NumericId) chartAccountId?: string;
}

export class SetupCreditDebitTypeDto {
  /** Stable row id from the wizard; Finish records each row's result under it so a retry never creates it twice. */
  @IsOptional() @IsString() @MaxLength(100) key?: string;
  @ApiProperty({ enum: MemoKind }) @IsEnum(MemoKind) memoKind!: MemoKind;
  @IsString() @IsNotEmpty() @MaxLength(250) name!: string;
  @IsString() @IsNotEmpty() @MaxLength(500) description!: string;
  @IsString() @IsNotEmpty() defaultCoaId!: string;
}

/** A category of the approved tree (decision 2026-12-15): seedPath marks a default category, which keeps its seed code when renamed. */
export class SetupItemCategoryNodeDto {
  @IsString() @IsNotEmpty() @MaxLength(250) name!: string;

  @ApiPropertyOptional({ type: [Number] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsInt({ each: true })
  @Min(0, { each: true })
  seedPath?: number[];

  @ApiPropertyOptional({ type: () => [SetupItemCategoryNodeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SetupItemCategoryNodeDto)
  children?: SetupItemCategoryNodeDto[];
}

/** A top-level category with the sub-categories the user kept. Finish saves each one as its own branch. */
export class SetupItemCategoryDto extends SetupItemCategoryNodeDto {
  /** Stable row id from the wizard; Finish records each row's result under it so a retry never creates it twice. */
  @IsOptional() @IsString() @MaxLength(100) key?: string;

  /** The user approved creating the Inventory, Sales, Cost of Sales and Expense accounts the category does not have yet. */
  @IsOptional() @IsBoolean() approveNewAccounts?: boolean;

  /** Accounts picked in the wizard (decision 2026-12-16); an omitted one is found by title, or created once approved. */
  @IsOptional() @IsString() @Matches(NumericId) inventoryAccountId?: string;
  @IsOptional() @IsString() @Matches(NumericId) salesAccountId?: string;
  @IsOptional() @IsString() @Matches(NumericId) costOfSalesAccountId?: string;
  @IsOptional() @IsString() @Matches(NumericId) expenseAccountId?: string;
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

  @ApiPropertyOptional({ type: [SetupCashAdvanceTypeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SetupCashAdvanceTypeDto)
  cashAdvanceTypes?: SetupCashAdvanceTypeDto[];

  @ApiPropertyOptional({ type: [SetupDiscountDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SetupDiscountDto)
  discounts?: SetupDiscountDto[];

  @ApiPropertyOptional({ type: [SetupCreditDebitTypeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SetupCreditDebitTypeDto)
  creditDebitTypes?: SetupCreditDebitTypeDto[];

  @ApiPropertyOptional({ type: [SetupItemCategoryDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SetupItemCategoryDto)
  itemCategories?: SetupItemCategoryDto[];
}

export class NewAccountSuggestionsDto {
  /** Default Accounts role keys (moduleCode:accountRole) still empty. */
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  roles!: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  usedAccountIds?: string[];
}

export class NewAccountSuggestionDto {
  @ApiProperty() role!: string;
  @ApiPropertyOptional({ description: 'Set when an account with the suggested title already fits the role.' }) existingAccountId?: string;
  @ApiPropertyOptional() parentId?: string;
  @ApiPropertyOptional() parentCode?: string;
  @ApiPropertyOptional() parentTitle?: string;
  @ApiProperty() accountCode!: string;
  @ApiProperty() accountTitle!: string;
  @ApiPropertyOptional() accountType?: string;
  @ApiPropertyOptional() accountLevel?: string;
  @ApiPropertyOptional() isPostingAccount?: boolean;
}

export class AccountingSetupRecommendationsResponseDto {
  @ApiProperty({ enum: ['AI', 'GROUPS'] })
  source!: 'AI' | 'GROUPS';
  @ApiProperty({ type: [AccountDefaultMappingDto] })
  mappings!: AccountDefaultMappingDto[];
  records!: SetupRecordsDto;
  @ApiPropertyOptional({ type: () => [SetupMemoAccountSuggestionDto] })
  memoAccounts?: SetupMemoAccountSuggestionDto[];
}

export class SetupMemoNewAccountDto {
  @ApiProperty() parentId!: string;
  @ApiProperty() parentCode!: string;
  @ApiProperty() parentTitle!: string;
  @ApiProperty() accountCode!: string;
  @ApiProperty() accountTitle!: string;
  @ApiProperty() accountType!: string;
  @ApiProperty() accountLevel!: string;
  @ApiProperty() accountNature!: string;
  @ApiProperty() isPostingAccount!: boolean;
}

/** AI's account for a default Credit or Debit Type, matched by memo kind and name. */
export class SetupMemoAccountSuggestionDto {
  @ApiProperty({ enum: MemoKind }) memoKind!: MemoKind;
  @ApiProperty() name!: string;
  @ApiPropertyOptional() accountId?: string;
  @ApiPropertyOptional({ type: () => SetupMemoNewAccountDto }) newAccount?: SetupMemoNewAccountDto;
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

  /** Keys of optional rows the user chose to skip, for example after they failed. */
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  skipKeys?: string[];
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
  /** Finish results by row key, so a reload shows what is already saved. */
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'SetupRowResultDto by row key' })
  results!: Record<string, SetupRowResultDto>;
}

export class SaveAccountingSetupDraftResponseDto {
  @ApiProperty({ description: 'When the draft was saved (ISO date-time)' })
  savedAt!: string;
}

/** One account a top-level item category would reuse (accountId set) or create at Finish (accountId null). */
export class ItemCategoryAccountPreviewDto {
  @ApiProperty()
  label!: string;
  @ApiProperty()
  accountTitle!: string;
  @ApiProperty({ type: String, nullable: true })
  accountId!: string | null;
  @ApiPropertyOptional()
  groupTitle?: string;
}

export class ItemCategoryAccountsPreviewDto {
  @ApiProperty()
  name!: string;
  @ApiProperty({ type: [ItemCategoryAccountPreviewDto] })
  accounts!: ItemCategoryAccountPreviewDto[];
  @ApiProperty({ type: String, nullable: true, description: 'Why the accounts could not be checked for this category' })
  message!: string | null;
}

/** One default record as the setup lists it. */
export class StandardRecordPreviewDto {
  name!: string;
  description?: string;
  details?: string;
  accountCode?: string;
  accountTitle?: string;
  discountType?: string;
  valueType?: string;
  value?: number;
  memoKind?: string;
  @ApiPropertyOptional({ type: [Number] })
  seedPath?: number[];
  @ApiPropertyOptional({ type: () => [StandardRecordPreviewDto] })
  children?: StandardRecordPreviewDto[];
}

export class StandardRecordGroupDto {
  @ApiProperty({ enum: StandardRecordGroups })
  group!: StandardRecordGroup;
  @ApiProperty({ type: [StandardRecordPreviewDto] })
  records!: StandardRecordPreviewDto[];
}

export class SetupRecordFailureDto {
  key!: string;
  name!: string;
  message!: string;
}

/** PENDING: Finish started the row but has not recorded its result yet (decision 2026-12-15). */
export const SetupRowResultStatuses = ['SAVED', 'FAILED', 'SKIPPED', 'PENDING'] as const;
export type SetupRowResultStatus = (typeof SetupRowResultStatuses)[number];

/** What Finish did with one row, kept by row key in the ACCOUNTING_SETUP layer until setup starts over. */
export class SetupRowResultDto {
  @ApiProperty({ enum: SetupRowResultStatuses })
  status!: SetupRowResultStatus;
  kind!: string;
  name!: string;
  message?: string;
  at!: string;
}

export class CompleteAccountingSetupResponseDto {
  message!: string;
  /** Rows saved by this request. */
  createdCount!: number;
  @ApiProperty({ type: [SetupRecordFailureDto] })
  recordFailures!: SetupRecordFailureDto[];
  /** Every row result so far, by row key. */
  @ApiProperty({ type: 'object', additionalProperties: true, description: 'SetupRowResultDto by row key' })
  results!: Record<string, SetupRowResultDto>;
  /** True only when setup is finished; false keeps it in progress with its draft. */
  complete!: boolean;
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

/** One-line party addresses from the user's workbook, to split into barangay, city or municipality and province. */
export class ResolvePartyAddressesDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  addresses!: string[];
}

export class ResolvedPartyAddressDto {
  addressLine1!: string;
  barangay!: string;
  cityMunicipality!: string;
  province!: string;
}

export class ResolvePartyAddressesResponseDto {
  /** Same order as the request; null where no known address matched. */
  @ApiProperty({ type: [ResolvedPartyAddressDto], nullable: true })
  addresses!: Array<ResolvedPartyAddressDto | null>;
}

/** A fix for one preview row; applied only when the user chooses it. */
export class ChartRowSuggestionDto {
  row!: number;
  message!: string;
  /** Field to suggested value. */
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  changes!: Record<string, string>;
}

/** An unused chart column that looks like one of our fields. */
export class ChartMappingSuggestionDto {
  @ApiProperty({ enum: ['accountLevel', 'statementSection'] })
  field!: 'accountLevel' | 'statementSection';
  header!: string;
  /** File value to our value. */
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  values!: Record<string, string>;
  message!: string;
}

export class PreviewChartWorkbookResponseDto {
  @ApiProperty({ type: [ChartAccountImportRowDto] })
  rows!: ChartAccountImportRowDto[];
  /** Rows of Sub Account 1 groups the preview added; they are not in the file. */
  @ApiProperty({ type: [Number] })
  addedRowNumbers!: number[];
  @ApiProperty({ type: [ChartAccountImportFailureDto] })
  failures!: ChartAccountImportFailureDto[];
  @ApiProperty({ type: [ChartRowSuggestionDto] })
  suggestions!: ChartRowSuggestionDto[];
  @ApiProperty({ type: [ChartMappingSuggestionDto] })
  mappingSuggestions!: ChartMappingSuggestionDto[];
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

  /** The step the list was uploaded from: every row becomes this kind. Without it, rows are sorted by their account. */
  @ApiPropertyOptional({ enum: SetupRecordKinds })
  @IsOptional()
  @IsIn(SetupRecordKinds)
  kind?: SetupRecordKind;
}

/** Own chart: suggest item categories from its account titles and, optionally, an uploaded list of categories. */
export class SuggestItemCategoriesDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  headers?: string[];

  @ApiPropertyOptional({ type: 'array', items: { type: 'array', items: { type: 'string' } } })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(UploadedRecordLimit)
  rows?: string[][];
}

export class ItemCategorySuggestionDto {
  name!: string;
  @ApiProperty({ type: [String] })
  basedOn!: string[];
}

export class SuggestItemCategoriesResponseDto {
  @ApiProperty({ enum: ['AI', 'TITLES', 'LIST'] })
  source!: 'AI' | 'TITLES' | 'LIST';
  @ApiProperty({ type: [ItemCategorySuggestionDto] })
  categories!: ItemCategorySuggestionDto[];
}

/** The accounts a top-level category would use: existing ones (accountId) and ones Finish would create (accountId null). */
export class PreviewItemCategoryAccountsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(250, { each: true })
  names!: string[];
}
