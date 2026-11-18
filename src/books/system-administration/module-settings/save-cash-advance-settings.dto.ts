import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, Max, Min, ValidateIf } from 'class-validator';
export const CashAdvanceDueDateBases = ['CASH_RELEASE', 'ACTUAL_ARRIVAL', 'ACTIVITY_COMPLETION'] as const;

export const CashAdvanceRefundDocumentTypes = ['AR', 'CR', 'OR'] as const;
export type CashAdvanceRefundDocumentType = (typeof CashAdvanceRefundDocumentTypes)[number];
export const CashAdvanceJvReleaseModes = ['COMBINED', 'SEPARATE'] as const;
export type CashAdvanceJvReleaseMode = (typeof CashAdvanceJvReleaseModes)[number];
export const CashAdvanceRequestPolicies = ['BLOCK_ANY', 'BLOCK_OVERDUE', 'SPECIAL_APPROVAL', 'WITHIN_LIMIT'] as const;
export type CashAdvanceRequestPolicy = (typeof CashAdvanceRequestPolicies)[number];
export const CashAdvanceLimitSources = ['TYPE', 'EMPLOYEE'] as const;
export type CashAdvanceLimitSource = (typeof CashAdvanceLimitSources)[number];

export class SaveCashAdvanceSettingsDto {
  @ApiPropertyOptional({ enum: CashAdvanceDueDateBases, default: 'CASH_RELEASE' })
  @IsOptional()
  @IsIn(CashAdvanceDueDateBases)
  defaultDueDateBasis?: (typeof CashAdvanceDueDateBases)[number];
  @ApiPropertyOptional({ enum: CashAdvanceRequestPolicies, default: 'WITHIN_LIMIT' })
  @IsOptional()
  @IsIn(CashAdvanceRequestPolicies)
  requestPolicy?: CashAdvanceRequestPolicy;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowPartialReturns?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowExcessReimbursement?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  allowMultipleLiquidationJvs?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Stored for future payroll integration.' })
  @IsOptional()
  @IsBoolean()
  autoSalaryDeduction?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Stored for future notification delivery.' })
  @IsOptional()
  @IsBoolean()
  reminderEnabled?: boolean;

  @ApiPropertyOptional({ default: 2 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  reminderDaysBefore?: number;

  @ApiPropertyOptional({ default: false, description: 'Stored for future notification delivery.' })
  @IsOptional()
  @IsBoolean()
  overdueAlertsEnabled?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Stored for future work-calendar integration.' })
  @IsOptional()
  @IsBoolean()
  useBusinessHours?: boolean;
  @ApiPropertyOptional({ default: false, description: 'Enable approval of amounts per Cash Advance employee row.' })
  @IsOptional()
  @IsBoolean()
  approvalAmountEnabled?: boolean;

  @ApiPropertyOptional({ default: true, description: 'Automatically close reconciled Cash Advances after final settlement.' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  autoCloseEnabled?: boolean;

  @ApiPropertyOptional({ enum: CashAdvanceJvReleaseModes, default: 'COMBINED', description: 'How Cash Advance releases are copied into a Journal Voucher.' })
  @IsOptional()
  @IsIn(CashAdvanceJvReleaseModes)
  journalVoucherReleaseMode?: CashAdvanceJvReleaseMode;

  @ApiPropertyOptional({ description: 'Branch override; omit for the company default.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiProperty({ example: 24 })
  @IsInt()
  @Min(1)
  @Max(8760)
  dueOffset: number;

  @ApiProperty({ enum: ['HOURS', 'DAYS'] })
  @IsIn(['HOURS', 'DAYS'])
  dueOffsetUnit: 'HOURS' | 'DAYS';

  @ApiPropertyOptional({ example: 7, description: 'Default number of calendar days from the CA Date when the employee has no Liquidation Term.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  defaultLiquidationDueDays?: number;

  @ApiPropertyOptional({
    example: 48,
    default: 48,
    description:
      'Default elapsed hours to liquidate when the Cash Advance Type has no Liquidation Term. Counted from the due date basis (fund release or travel arrival).',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(8760)
  defaultLiquidationHours?: number;

  @ApiPropertyOptional({ description: 'Allow selecting a different Liquidation Term from the employee default on a Cash Advance.' })
  @IsOptional()
  @IsBoolean()
  allowLiquidationTermOverride?: boolean;

  @ApiPropertyOptional({ nullable: true, example: 5000 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  defaultLimit?: number | null;

  @ApiPropertyOptional({
    enum: CashAdvanceLimitSources,
    nullable: true,
    description: 'Use the selected limit source, then the company default. Omit to preserve existing settings.',
  })
  @IsOptional()
  @IsIn(CashAdvanceLimitSources)
  limitSource?: CashAdvanceLimitSource | null;

  @ApiProperty()
  @IsBoolean()
  allowPartyLimitOverride: boolean;

  @ApiProperty()
  @IsBoolean()
  allowConcurrentRequests: boolean;

  @ApiPropertyOptional({
    enum: CashAdvanceRefundDocumentTypes,
    isArray: true,
    minItems: 1,
    maxItems: 3,
    uniqueItems: true,
    description: 'Allowed receipt modules for unused Cash Advance returns. Select at least one.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsIn(CashAdvanceRefundDocumentTypes, { each: true })
  allowedRefundDocumentTypes?: CashAdvanceRefundDocumentType[];

  @ApiPropertyOptional({ description: 'Allow partial Cash Advance refunds across AR, CR and OR. Defaults to one receipt module.' })
  @IsOptional()
  @IsBoolean()
  allowMultipleRefundDestinations?: boolean;
}
