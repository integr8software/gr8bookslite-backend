import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, Max, Min } from 'class-validator';
import { SetDisbursementVoucherCheckReleaseDto } from '../../disbursement-voucher/dto/disbursement-voucher-check-release.dto';
import { DisbursementVoucherCheckStatuses, type DisbursementVoucherCheckStatus } from '../../disbursement-voucher/utils/disbursement-voucher-check-status.util';

export const PaymentAndCheckReleaseSortColumns = ['checkDate', 'checkNo', 'dvNo', 'payee', 'bankName', 'amount', 'releaseStatus', 'releasedAt'] as const;

export class GetPaymentAndCheckReleaseListQueryDto {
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

  @ApiPropertyOptional({ description: 'Search check number, DV number, payee, bank or linked Cash Advance number.' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: DisbursementVoucherCheckStatuses })
  @IsOptional()
  @IsIn(DisbursementVoucherCheckStatuses)
  status?: DisbursementVoucherCheckStatus;

  @ApiPropertyOptional({ description: 'Bank name filter (contains).' })
  @IsOptional()
  @IsString()
  bankName?: string;

  @ApiPropertyOptional({ description: 'Check date from (YYYY-MM-DD).' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ description: 'Check date to (YYYY-MM-DD).' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  branchUnitId?: number;

  @ApiPropertyOptional({ enum: PaymentAndCheckReleaseSortColumns })
  @IsOptional()
  @IsIn(PaymentAndCheckReleaseSortColumns)
  sortBy?: (typeof PaymentAndCheckReleaseSortColumns)[number];

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc';
}

export class SetPaymentAndCheckReleaseStatusDto extends SetDisbursementVoucherCheckReleaseDto {
  @ApiProperty({ description: 'Disbursement Voucher ID that issued the check.' })
  @IsString()
  @IsNotEmpty()
  dvId!: string;
}

export class PaymentAndCheckReleaseRecordDto {
  @ApiProperty({ description: 'Row key: DV ID and check number.' }) id!: string;
  @ApiProperty() dvId!: string;
  @ApiProperty() dvNo!: string;
  @ApiProperty() dvStatus!: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) branchUnitId!: number | null;
  @ApiProperty() checkNo!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) checkDate!: string | null;
  @ApiProperty() bankName!: string;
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
  @ApiProperty({ type: String, isArray: true, description: 'Cash Advances released or settled by this DV.' }) cashAdvanceNos!: string[];
}

export class PaymentAndCheckReleaseStatusCountsDto {
  @ApiProperty() UNRELEASED!: number;
  @ApiProperty() RELEASED!: number;
  @ApiProperty() CLEARED!: number;
  @ApiProperty() CANCELLED!: number;
}

export class PaymentAndCheckReleasePaginationDto {
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() total!: number;
  @ApiProperty() totalPages!: number;
}

export class PaymentAndCheckReleaseListResponseDto {
  @ApiProperty({ type: () => PaymentAndCheckReleaseRecordDto, isArray: true }) records!: PaymentAndCheckReleaseRecordDto[];
  @ApiProperty({ type: () => PaymentAndCheckReleasePaginationDto }) pagination!: PaymentAndCheckReleasePaginationDto;
  @ApiProperty({
    type: () => PaymentAndCheckReleaseStatusCountsDto,
    description: 'Check counts per status for the current filters (ignoring the status filter).',
  })
  statusCounts!: PaymentAndCheckReleaseStatusCountsDto;
}
