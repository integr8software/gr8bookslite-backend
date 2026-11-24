import { ApiProperty } from '@nestjs/swagger';
import {
  CashAdvanceDueDateBases,
  CashAdvanceJvReleaseModes,
  CashAdvanceOverLimitSubmissions,
  CashAdvanceRefundDocumentTypes,
  CashAdvanceRequestPolicies,
  type CashAdvanceJvReleaseMode,
  type CashAdvanceOverLimitSubmission,
  type CashAdvanceRefundDocumentType,
  type CashAdvanceRequestPolicy,
} from './save-cash-advance-settings.dto';

export class CashAdvanceSettingsResponseDto {
  @ApiProperty({ enum: CashAdvanceDueDateBases }) defaultDueDateBasis!: (typeof CashAdvanceDueDateBases)[number];
  @ApiProperty({ enum: CashAdvanceRequestPolicies }) requestPolicy!: CashAdvanceRequestPolicy;
  @ApiProperty() allowPartialReturns!: boolean;
  @ApiProperty() allowExcessReimbursement!: boolean;
  @ApiProperty() allowMultipleLiquidationJvs!: boolean;
  @ApiProperty() autoSalaryDeduction!: boolean;
  @ApiProperty() reminderEnabled!: boolean;
  @ApiProperty() reminderDaysBefore!: number;
  @ApiProperty() overdueAlertsEnabled!: boolean;
  @ApiProperty() useBusinessHours!: boolean;
  @ApiProperty({ default: false })
  approvalAmountEnabled!: boolean;

  @ApiProperty({ default: true })
  autoCloseEnabled!: boolean;

  @ApiProperty({ enum: CashAdvanceJvReleaseModes, default: 'COMBINED' })
  journalVoucherReleaseMode!: CashAdvanceJvReleaseMode;

  @ApiProperty()
  dueOffset!: number;

  @ApiProperty({ enum: ['HOURS', 'DAYS'] })
  dueOffsetUnit!: 'HOURS' | 'DAYS';

  @ApiProperty({ example: 7 })
  defaultLiquidationDueDays!: number;

  @ApiProperty({ example: 48, description: 'Elapsed hours to liquidate when the Cash Advance Type has no Liquidation Term.' })
  defaultLiquidationHours!: number;

  @ApiProperty()
  allowLiquidationTermOverride!: boolean;

  @ApiProperty({ nullable: true, type: Number, description: 'Company default employee limit, used when an employee has no limit.' })
  defaultLimit!: number | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Fallback Employee Payable account (Chart of Accounts ID) for reimbursements when the employee has no Employee Payable Disbursement Type.',
  })
  employeePayableAccountId!: string | null;

  @ApiProperty({ enum: CashAdvanceOverLimitSubmissions, default: 'BLOCK', description: 'Allow Cash Advance Submission Above Limit.' })
  overLimitSubmission!: CashAdvanceOverLimitSubmission;

  @ApiProperty()
  allowMultipleRefundDestinations!: boolean;

  @ApiProperty({ enum: CashAdvanceRefundDocumentTypes, isArray: true, minItems: 1, maxItems: 3, uniqueItems: true })
  allowedRefundDocumentTypes!: CashAdvanceRefundDocumentType[];
}

export const CashAdvanceSettingSources = ['SYSTEM', 'COMPANY', 'BRANCH'] as const;
export type CashAdvanceSettingSource = (typeof CashAdvanceSettingSources)[number];

export class CashAdvanceSettingSourceResponseDto {
  @ApiProperty({ description: 'Setting key.' })
  key!: string;

  @ApiProperty({ enum: CashAdvanceSettingSources, description: 'Layer that supplies the effective value.' })
  source!: CashAdvanceSettingSource;
}

export class CashAdvanceSettingsLayersResponseDto {
  @ApiProperty({ nullable: true, type: Number, description: 'Branch being edited; null for the company default.' })
  branchUnitId!: number | null;

  @ApiProperty({ type: () => CashAdvanceSettingsResponseDto, description: 'Values the backend enforces for this scope.' })
  effective!: CashAdvanceSettingsResponseDto;

  @ApiProperty({ type: () => CashAdvanceSettingsResponseDto, description: 'System defaults used when nothing is configured.' })
  defaults!: CashAdvanceSettingsResponseDto;

  @ApiProperty({ type: () => CashAdvanceSettingsResponseDto, description: 'Company values a branch inherits.' })
  company!: CashAdvanceSettingsResponseDto;

  @ApiProperty({ type: () => CashAdvanceSettingSourceResponseDto, isArray: true })
  sources!: CashAdvanceSettingSourceResponseDto[];
}

export class SaveCashAdvanceSettingsResponseDto {
  @ApiProperty({ type: () => CashAdvanceSettingsResponseDto })
  cashAdvance!: CashAdvanceSettingsResponseDto;

  @ApiProperty({ type: () => CashAdvanceSettingsLayersResponseDto })
  layers!: CashAdvanceSettingsLayersResponseDto;
}

export class EmployeeCashAdvanceLimitResponseDto {
  @ApiProperty({ description: 'Employee party ID.' })
  id!: string;

  @ApiProperty({ description: 'Employee party code.' })
  code!: string;

  @ApiProperty({ description: 'Employee full name, falling back to the party name or code.' })
  name!: string;

  @ApiProperty({ nullable: true, type: Number, description: 'Employee Cash Advance limit, or null when none is set.' })
  limit!: number | null;
}

export class EmployeeCashAdvanceLimitListResponseDto {
  @ApiProperty({ type: () => EmployeeCashAdvanceLimitResponseDto, isArray: true })
  records!: EmployeeCashAdvanceLimitResponseDto[];
}

export class SaveEmployeeCashAdvanceLimitResponseDto {
  @ApiProperty({ type: () => EmployeeCashAdvanceLimitResponseDto })
  record!: EmployeeCashAdvanceLimitResponseDto;
}
