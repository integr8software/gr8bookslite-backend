import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { DisbursementVoucherCheckStatuses, type DisbursementVoucherCheckStatus } from '../../disbursement-voucher/utils/disbursement-voucher-check-status.util';

/** CV rows are the cash of a Cash Voucher; DV rows are one check of a Disbursement Voucher. */
export const CashAndCheckReleaseVoucherTypes = ['CV', 'DV'] as const;
export type CashAndCheckReleaseVoucherType = (typeof CashAndCheckReleaseVoucherTypes)[number];

export const CashAndCheckReleaseSortColumns = [
  'checkDate',
  'checkNo',
  'voucherNo',
  'voucherType',
  'payee',
  'bankName',
  'amount',
  'releaseStatus',
  'releasedAt',
] as const;

export class GetCashAndCheckReleaseListQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiPropertyOptional({ description: 'Search check number, voucher number, payee, bank, released to or linked Cash Advance number.' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: DisbursementVoucherCheckStatuses })
  @IsOptional()
  @IsIn(DisbursementVoucherCheckStatuses)
  status?: DisbursementVoucherCheckStatus;

  @ApiPropertyOptional({ enum: CashAndCheckReleaseVoucherTypes, description: 'CV lists cash only; DV lists checks only.' })
  @IsOptional()
  @IsIn(CashAndCheckReleaseVoucherTypes)
  voucherType?: CashAndCheckReleaseVoucherType;

  @ApiPropertyOptional({ description: 'Bank name filter (contains). Cash rows have no bank.' })
  @IsOptional()
  @IsString()
  bankName?: string;

  @ApiPropertyOptional({ description: 'Date from (YYYY-MM-DD): check date, or document date for cash.' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ description: 'Date to (YYYY-MM-DD): check date, or document date for cash.' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  branchUnitId?: number;

  @ApiPropertyOptional({ enum: CashAndCheckReleaseSortColumns })
  @IsOptional()
  @IsIn(CashAndCheckReleaseSortColumns)
  sortBy?: (typeof CashAndCheckReleaseSortColumns)[number];

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc';
}

export class SetCashAndCheckReleaseStatusDto {
  @ApiProperty({ enum: CashAndCheckReleaseVoucherTypes })
  @IsIn(CashAndCheckReleaseVoucherTypes)
  voucherType!: CashAndCheckReleaseVoucherType;

  @ApiProperty({ description: 'Cash Voucher or Disbursement Voucher ID.' })
  @IsString()
  @IsNotEmpty()
  voucherId!: string;

  @ApiPropertyOptional({ description: 'Check number on the Disbursement Voucher. Required for DV; ignored for CV.', example: '000123' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  checkNo?: string;

  @ApiProperty({
    enum: DisbursementVoucherCheckStatuses,
    description:
      'RELEASED records or corrects a release; UNRELEASED undoes it (correction). Checks only: CLEARED marks a released check as encashed; CANCELLED voids the check.',
  })
  @IsIn(DisbursementVoucherCheckStatuses)
  status!: DisbursementVoucherCheckStatus;

  @ApiPropertyOptional({
    description: 'Release date and time (ISO; without an offset it is Manila time, a date alone means 00:00). Required when status is RELEASED.',
    example: '2026-12-02T14:00:00+08:00',
  })
  @IsOptional()
  @IsDateString()
  releasedAt?: string;

  @ApiPropertyOptional({ description: 'Date and time the check cleared at the bank (same format). Required when status is CLEARED.' })
  @IsOptional()
  @IsDateString()
  clearedAt?: string;

  @ApiPropertyOptional({ description: 'Person the cash or check was released to. Required when status is RELEASED.', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  releasedTo?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;

  @ApiPropertyOptional({ description: 'Required when changing or undoing a release, and when cancelling a check.', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  correctionReason?: string;
}

export class CashAndCheckReleaseRecordDto {
  @ApiProperty({ description: 'Row key: CV:<id> for cash, DV:<id>:<check number> for a check.' }) id!: string;
  @ApiProperty({ enum: CashAndCheckReleaseVoucherTypes }) voucherType!: CashAndCheckReleaseVoucherType;
  @ApiProperty() voucherId!: string;
  @ApiProperty() voucherNo!: string;
  @ApiProperty() voucherStatus!: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) branchUnitId!: number | null;
  @ApiProperty({ description: 'Voucher document date (YYYY-MM-DD).' }) documentDate!: string;
  @ApiProperty({ description: 'Check number; empty for cash.' }) checkNo!: string;
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Check date; null for cash.' }) checkDate!: string | null;
  @ApiProperty({ description: 'Bank name; empty for cash.' }) bankName!: string;
  @ApiProperty() payee!: string;
  @ApiProperty() amount!: number;
  @ApiProperty({ enum: DisbursementVoucherCheckStatuses }) releaseStatus!: DisbursementVoucherCheckStatus;
  @ApiProperty({ enum: DisbursementVoucherCheckStatuses, isArray: true }) allowedStatuses!: DisbursementVoucherCheckStatus[];
  @ApiPropertyOptional({ nullable: true, type: String }) releasedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) releasedTo!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) clearedAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) cancelledAt!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) remarks!: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) lastCorrectionReason!: string | null;
  @ApiProperty({ type: String, isArray: true, description: 'Cash Advances released or settled by this voucher.' }) cashAdvanceNos!: string[];
}

export class CashAndCheckReleaseStatusCountsDto {
  @ApiProperty() UNRELEASED!: number;
  @ApiProperty() RELEASED!: number;
  @ApiProperty() CLEARED!: number;
  @ApiProperty() CANCELLED!: number;
}

export class CashAndCheckReleasePaginationDto {
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() total!: number;
  @ApiProperty() totalPages!: number;
}

export class CashAndCheckReleaseListResponseDto {
  @ApiProperty({ type: () => CashAndCheckReleaseRecordDto, isArray: true }) records!: CashAndCheckReleaseRecordDto[];
  @ApiProperty({ type: () => CashAndCheckReleasePaginationDto }) pagination!: CashAndCheckReleasePaginationDto;
  @ApiProperty({
    type: () => CashAndCheckReleaseStatusCountsDto,
    description: 'Row counts per status for the current filters (ignoring the status filter).',
  })
  statusCounts!: CashAndCheckReleaseStatusCountsDto;
}
