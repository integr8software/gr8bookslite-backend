import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDateString, IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { FundAccountingMethod, FundClassification, FundStatus } from '#gr8neo/prisma/books';
import { toOptionalInt } from '../../../../common/utils/dto-transform.util';

export class CreateFundMaintenanceDto {
  @ApiProperty({ enum: FundClassification }) @IsEnum(FundClassification) classification!: FundClassification;
  @ApiPropertyOptional({
    enum: FundAccountingMethod,
    default: FundAccountingMethod.IMPREST,
    description: 'Changeable only while the fund is pending with no live opening or establishment payment',
  })
  @IsOptional()
  @IsEnum(FundAccountingMethod)
  accountingMethod?: FundAccountingMethod;
  @ApiProperty({ maxLength: 150, example: 'Head Office Petty Cash' }) @IsString() @IsNotEmpty() @MaxLength(150) fundName!: string;
  @ApiProperty({ description: 'Employee party id of the accountable custodian' }) @IsString() @IsNotEmpty() custodianPartyId!: string;
  @ApiProperty() @IsString() @IsNotEmpty() responsibilityCenterId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() projectId?: string;
  @ApiPropertyOptional({ description: 'Defaults to the company base currency' }) @IsOptional() @IsString() @MaxLength(10) currencyCode?: string;
  @ApiProperty({ description: 'Posting chart account debited when the fund is established' }) @IsString() @IsNotEmpty() fundAccountId!: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Revenue posting account credited when a count sheet overage is recognized; empty clears it',
  })
  @IsOptional()
  @IsString()
  cashOverAccountId?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Expense posting account used for shortage write-offs; empty clears it' })
  @IsOptional()
  @IsString()
  cashShortAccountId?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, deprecated: true, description: 'Legacy alias for cashOverAccountId' })
  @IsOptional()
  @IsString()
  cashOverShortAccountId?: string | null;
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) remarks?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => toOptionalInt(value)) @IsInt() branchUnitId?: number;
}

export class UpdateFundMaintenanceDto extends PartialType(CreateFundMaintenanceDto) {}

/**
 * ACTIVE <-> SUSPENDED; ACTIVE/SUSPENDED -> FOR_CLOSURE (initiate closure); FOR_CLOSURE -> ACTIVE (cancel closure,
 * only while no closure return is live). CLOSED is set by POST :id/close once the closure is complete.
 */
export class UpdateFundMaintenanceStatusDto {
  @ApiProperty({ enum: [FundStatus.ACTIVE, FundStatus.SUSPENDED, FundStatus.FOR_CLOSURE] })
  @IsIn([FundStatus.ACTIVE, FundStatus.SUSPENDED, FundStatus.FOR_CLOSURE])
  status!: FundStatus;

  @ApiPropertyOptional({ maxLength: 500, description: 'Reason, kept in the audit trail' }) @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

/** Custodian turnover (decision 2026-11-28, round 2): completed from an approved, settled TURNOVER count sheet. */
export class FundTurnoverDto {
  @ApiProperty({ description: 'The approved TURNOVER count sheet that names the incoming custodian', example: '9' })
  @IsString()
  @IsNotEmpty()
  countSheetId!: string;
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class FundCloseDto {
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) remarks?: string;
}

export class GetFundHistoryQueryDto {
  @ApiPropertyOptional({ description: 'Inclusive ISO date-time cutoff' }) @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional({ description: 'Inclusive ISO date-time cutoff' }) @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Transform(({ value }) => toOptionalInt(value)) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ default: 50, maximum: 500 }) @IsOptional() @Transform(({ value }) => toOptionalInt(value)) @IsInt() @Min(1) @Max(500) limit?: number;
}

/** Organizational reassignment of an existing fund. Historical documents keep their responsibility center snapshot. */
export class FundResponsibilityCenterReassignDto {
  @ApiProperty({ example: '4' }) @IsString() @IsNotEmpty() responsibilityCenterId!: string;
  @ApiProperty({ maxLength: 500 }) @IsString() @IsNotEmpty() @MaxLength(500) reason!: string;
}

export const FundMaintenanceSortFields = ['fundCode', 'fundName', 'classification', 'status', 'createdAt', 'updatedAt'] as const;
export type FundMaintenanceSortField = (typeof FundMaintenanceSortFields)[number];

export class GetFundMaintenanceListQueryDto {
  @ApiPropertyOptional({ description: 'Search fund code, fund name or custodian', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: FundClassification }) @IsOptional() @IsEnum(FundClassification) classification?: FundClassification;
  @ApiPropertyOptional({ enum: FundStatus }) @IsOptional() @IsEnum(FundStatus) status?: FundStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() custodianPartyId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() responsibilityCenterId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => toOptionalInt(value)) @IsInt() branchUnitId?: number;

  @ApiPropertyOptional({ minimum: 1, default: 1 }) @IsOptional() @Transform(({ value }) => toOptionalInt(value)) @IsInt() @Min(1) page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 500, default: 50 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @ApiPropertyOptional({ enum: FundMaintenanceSortFields, default: 'fundCode' })
  @IsOptional()
  @IsIn(FundMaintenanceSortFields)
  sortBy?: FundMaintenanceSortField;
  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' }) @IsOptional() @IsIn(['asc', 'desc']) sortDirection?: 'asc' | 'desc';
}

export class GetFundMaintenanceOptionsQueryDto {
  @ApiPropertyOptional({ enum: FundClassification }) @IsOptional() @IsEnum(FundClassification) classification?: FundClassification;
  @ApiPropertyOptional({ enum: FundStatus, isArray: true, description: 'Defaults to ACTIVE' })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : Array.isArray(value) ? value : String(value).split(',')))
  @IsEnum(FundStatus, { each: true })
  statuses?: FundStatus[];
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => toOptionalInt(value)) @IsInt() branchUnitId?: number;
}
