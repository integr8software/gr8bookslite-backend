import { ApiProperty } from '@nestjs/swagger';
import {
  CashAdvanceJvReleaseModes,
  CashAdvanceRefundDocumentTypes,
  type CashAdvanceJvReleaseMode,
  type CashAdvanceRefundDocumentType,
  CashAdvanceRequestPolicies,
  type CashAdvanceRequestPolicy,
  CashAdvanceLimitSources,
  type CashAdvanceLimitSource,
} from './save-cash-advance-settings.dto';
import { CashAdvanceDueDateBases } from './save-cash-advance-settings.dto';

export class ModuleSettingsModuleResponseDto {
  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ nullable: true, type: String })
  description!: string | null;
}

export class ModuleSettingsBranchResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty({ nullable: true, type: String })
  code!: string | null;

  @ApiProperty()
  name!: string;
}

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

  @ApiProperty({ nullable: true, type: Number })
  defaultLimit!: number | null;

  @ApiProperty({ enum: CashAdvanceLimitSources, nullable: true })
  limitSource!: CashAdvanceLimitSource | null;

  @ApiProperty()
  allowPartyLimitOverride!: boolean;

  @ApiProperty()
  allowConcurrentRequests!: boolean;

  @ApiProperty()
  allowMultipleRefundDestinations!: boolean;

  @ApiProperty({ enum: CashAdvanceRefundDocumentTypes, isArray: true, minItems: 1, maxItems: 3, uniqueItems: true })
  allowedRefundDocumentTypes!: CashAdvanceRefundDocumentType[];
}

export class ModuleSettingsResponseDto {
  @ApiProperty({ type: () => ModuleSettingsModuleResponseDto, isArray: true })
  modules!: ModuleSettingsModuleResponseDto[];

  @ApiProperty({ type: () => ModuleSettingsBranchResponseDto, isArray: true })
  branches!: ModuleSettingsBranchResponseDto[];

  @ApiProperty({ type: () => CashAdvanceSettingsResponseDto })
  cashAdvance!: CashAdvanceSettingsResponseDto;
}

export class SaveCashAdvanceSettingsResponseDto {
  @ApiProperty({ type: () => CashAdvanceSettingsResponseDto })
  cashAdvance!: CashAdvanceSettingsResponseDto;
}
