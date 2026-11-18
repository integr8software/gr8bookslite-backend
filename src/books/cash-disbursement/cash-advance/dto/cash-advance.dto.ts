import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CashAdvanceStatus } from '#gr8neo/prisma/books';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  Matches,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumberString,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { normalizeNumberStringInput } from '../../../../common/utils/dto-transform.util';

export class CashAdvanceAccountingEntryDto {
  @ApiPropertyOptional({ example: '5000' })
  @IsString()
  @IsOptional()
  id?: string;

  @ApiPropertyOptional({ example: '1010103000' })
  @IsString()
  @IsOptional()
  accountCode?: string;

  @ApiPropertyOptional({ example: 'Cash Advance - Employees' })
  @IsString()
  @IsOptional()
  accountTitle?: string;

  @ApiPropertyOptional({ example: '12500.00' })
  @IsString()
  @IsOptional()
  debit?: string;

  @ApiPropertyOptional({ example: '0.00' })
  @IsString()
  @IsOptional()
  credit?: string;

  @ApiPropertyOptional({ example: 'EMP-0017' })
  @IsString()
  @IsOptional()
  partyCode?: string;

  @ApiPropertyOptional({ example: 'Maria Santos' })
  @IsString()
  @IsOptional()
  partyName?: string;

  @ApiPropertyOptional({ example: 'Travel advance' })
  @IsString()
  @IsOptional()
  particulars?: string;

  @ApiPropertyOptional({ example: 'Operations' })
  @IsString()
  @IsOptional()
  responsibilityCenter?: string;
}

export class CreateCashAdvanceDto {
  @ApiPropertyOptional({ description: 'Branch Unit ID', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiPropertyOptional({ description: 'Default disbursement type ID', example: '1' })
  @IsString()
  @IsOptional()
  disbursementTypeId?: string;

  @ApiPropertyOptional({ description: 'Disbursement type name snapshot', example: 'Cash Advance' })
  @IsString()
  @IsOptional()
  disbursementType?: string;

  @ApiPropertyOptional({ description: 'Linked chart account ID', example: '2' })
  @IsString()
  @IsOptional()
  disbursementAccountId?: string;

  @ApiPropertyOptional({ description: 'Legacy credit account ID alias', example: '2' })
  @IsString()
  @IsOptional()
  creditAccountId?: string;

  @ApiPropertyOptional({ example: '1010103000' })
  @IsString()
  @IsOptional()
  accountCode?: string;

  @ApiPropertyOptional({ example: 'Cash Advance - Employees' })
  @IsString()
  @IsOptional()
  accountTitle?: string;

  @ApiPropertyOptional({ example: 'PHP' })
  @IsString()
  @IsOptional()
  currency?: string;

  @ApiPropertyOptional({ example: '1.0000' })
  @IsString()
  @IsOptional()
  exchangeRate?: string;

  @ApiProperty({ example: '2026-08-28' })
  @IsDateString()
  @IsNotEmpty()
  documentDate: string;

  @ApiPropertyOptional({ description: 'Company Cash Advance Type ID. Required when submitting a new Cash Advance.' })
  @IsOptional()
  @IsString()
  cashAdvanceTypeId?: string;

  @ApiPropertyOptional({ description: 'Expected arrival or activity completion date for event-based types.' })
  @IsOptional()
  @IsDateString()
  expectedEventDate?: string;

  @ApiPropertyOptional({ description: 'Exact expected arrival/completion instant, including timezone.' })
  @IsOptional()
  @IsDateString()
  @Matches(/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/)
  expectedEventAt?: string;

  @ApiPropertyOptional({ description: 'Liquidation Term ID selected for this Cash Advance.' })
  @IsOptional()
  @IsString()
  liquidationTermId?: string;

  @ApiPropertyOptional({ description: 'Liquidation Term name used when the due date was set.' })
  @IsOptional()
  @IsString()
  liquidationTermName?: string;

  @ApiPropertyOptional({ description: 'Liquidation due date', example: '2026-09-30' })
  @IsOptional()
  @IsDateString()
  liquidationDueDate?: string;

  @ApiPropertyOptional({ description: 'Requested Date Needed, no later than the configured CA Date offset.' })
  @IsOptional()
  @IsDateString()
  dateNeededAt?: string;

  @ApiPropertyOptional({ example: 'CA-2026-000001' })
  @IsString()
  @IsOptional()
  transactionNo?: string;

  @ApiPropertyOptional({ description: 'Legacy alias for transactionNo' })
  @IsString()
  @IsOptional()
  transNo?: string;

  @ApiPropertyOptional({ description: 'Advance Recipient: employee Party code accountable for the funds.', example: 'EMP-0017' })
  @IsString()
  @IsOptional()
  partyCode?: string;

  @ApiPropertyOptional({ description: 'Advance Recipient name.', example: 'Maria Santos' })
  @IsString()
  @IsOptional()
  partyName?: string;

  @ApiPropertyOptional({ description: 'Requestor Party code (who files the request).', example: 'EMP-0003' })
  @IsString()
  @IsOptional()
  requestorCode?: string;

  @ApiPropertyOptional({ description: 'Requestor name.', example: 'Juan Dela Cruz' })
  @IsString()
  @IsOptional()
  requestorName?: string;

  @ApiPropertyOptional({ description: 'Requested Cash Advance amount.', example: '12500.00' })
  @Transform(({ value }) => normalizeNumberStringInput(value))
  @IsNumberString()
  @IsOptional()
  amount?: string;

  @ApiPropertyOptional({ example: 'Travel advance', maxLength: 500 })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  particulars?: string;

  @ApiPropertyOptional({ example: 'Implementation Projects' })
  @IsString()
  @IsOptional()
  projectName?: string;

  @ApiPropertyOptional({ example: 'IMPL-PROJ' })
  @IsString()
  @IsOptional()
  projectCode?: string;

  @ApiPropertyOptional({ description: 'Project ID' })
  @IsString()
  @IsOptional()
  projectId?: string;

  @ApiPropertyOptional({ description: 'Responsibility center ID' })
  @IsString()
  @IsOptional()
  responsibilityCenterId?: string;

  @ApiPropertyOptional({ description: 'Responsibility center name' })
  @IsString()
  @IsOptional()
  responsibilityCenter?: string;

  @ApiPropertyOptional({ description: 'Responsibility center code' })
  @IsString()
  @IsOptional()
  responsibilityCenterCode?: string;

  @ApiPropertyOptional({ description: 'Legacy alias for Project Name', example: 'Implementation Projects' })
  @IsString()
  @IsOptional()
  projectRef?: string;

  @ApiPropertyOptional({ example: 'Operations' })
  @IsString()
  @IsOptional()
  costCenter?: string;

  @ApiPropertyOptional({ example: 'Batch remarks', maxLength: 500 })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  remarks?: string;

  @ApiPropertyOptional({ example: 'Check' })
  @IsString()
  @IsOptional()
  paymentMethod?: string;

  @ApiPropertyOptional({ description: 'From Bank account ID for the payment voucher' })
  @IsString()
  @IsOptional()
  fromBankId?: string;

  @ApiPropertyOptional({ description: 'From Account No. snapshot' })
  @IsString()
  @IsOptional()
  fromAccountNo?: string;

  @ApiPropertyOptional({ description: 'To Bank for bank transfer' })
  @IsString()
  @IsOptional()
  toBank?: string;

  @ApiPropertyOptional({ description: 'To Account No. for bank transfer' })
  @IsString()
  @IsOptional()
  toAccountNo?: string;

  @ApiPropertyOptional({ enum: CashAdvanceStatus, example: CashAdvanceStatus.DRAFT })
  @IsEnum(CashAdvanceStatus)
  @IsOptional()
  status?: CashAdvanceStatus;

  @ApiPropertyOptional({ type: () => [CashAdvanceAccountingEntryDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CashAdvanceAccountingEntryDto)
  @IsOptional()
  accountingEntries?: CashAdvanceAccountingEntryDto[];
}

export class UpdateCashAdvanceDto extends CreateCashAdvanceDto {}

export const CashAdvanceQuickEntryMaxRows = 50;

export class CreateCashAdvanceQuickEntryDto {
  @ApiPropertyOptional({ description: 'Branch Unit ID applied to every entry', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiProperty({ type: () => [CreateCashAdvanceDto], description: 'One Cash Advance draft is created per entry.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CashAdvanceQuickEntryMaxRows)
  @ValidateNested({ each: true })
  @Type(() => CreateCashAdvanceDto)
  entries!: CreateCashAdvanceDto[];
}

export class CashAdvanceQuickEntryResponseDto {
  @ApiProperty({ type: [String], description: 'Transaction numbers of the created drafts, in entry order.' })
  transactionNos!: string[];
}

export class UpdateCashAdvanceEventDateDto {
  @ApiProperty({ description: 'Actual arrival or activity completion date (YYYY-MM-DD) or exact ISO date-time.' })
  @IsDateString()
  eventDate!: string;
}

export class UpdateCashAdvanceStatusDto {
  @ApiProperty({ enum: CashAdvanceStatus, example: CashAdvanceStatus.FOR_APPROVAL })
  @IsEnum(CashAdvanceStatus)
  @IsNotEmpty()
  status: CashAdvanceStatus;

  @ApiPropertyOptional({ description: 'Reason for status transition' })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class GetCashAdvanceListQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ description: 'Search transaction no, party, account, or remarks' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'DRAFT, FOR_APPROVAL, POSTED, DISAPPROVED, or CANCELLED' })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  partyCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  startDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  endDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sortBy?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sortOrder?: string;
}

export class CashAdvancePaginationMetaDto {
  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 10 })
  limit: number;

  @ApiProperty({ example: 50 })
  total: number;

  @ApiProperty({ example: 5 })
  totalPages: number;
}

export class CashAdvanceRecordResponseDto {
  @ApiPropertyOptional() cashAdvanceTypeId?: string | null;
  @ApiPropertyOptional() cashAdvanceTypeName?: string;
  @ApiPropertyOptional() expectedEventDate?: string;
  @ApiPropertyOptional() actualEventDate?: string;
  @ApiPropertyOptional() expectedEventAt?: string;
  @ApiPropertyOptional() actualEventAt?: string;
  @ApiProperty({ example: 'CA-2026-000001' })
  id: string;

  @ApiProperty({ example: 'CA-2026-000001' })
  transactionNo: string;

  @ApiPropertyOptional({ example: 'CA-TMP-000001' })
  temporaryTransactionNo?: string | null;

  @ApiPropertyOptional({ description: 'Liquidation Term ID saved with the Cash Advance.' })
  liquidationTermId?: string | null;

  @ApiPropertyOptional({ description: 'Liquidation Term name saved with the Cash Advance.' })
  liquidationTermName?: string;

  @ApiPropertyOptional({ description: 'Liquidation deadline.' })
  liquidationDueDate?: string;

  @ApiPropertyOptional({ description: 'Exact liquidation due instant (ISO). Empty until the fund release posts for a fund-release basis.' })
  liquidationDueAt?: string;

  @ApiPropertyOptional({ description: 'Posting time of the first effective fund release (ISO).' })
  releasedAt?: string;

  @ApiPropertyOptional({
    enum: ['CASH_RELEASE', 'ACTUAL_ARRIVAL', 'ACTIVITY_COMPLETION', ''],
    description: 'Due date basis snapshotted from the Cash Advance Type.',
  })
  dueDateBasis?: string;

  @ApiPropertyOptional({ description: 'Requested Date Needed.' })
  dateNeededAt?: string;

  @ApiPropertyOptional({ description: 'Project ID' })
  projectId?: string | null;

  @ApiPropertyOptional({ description: 'Responsibility center ID' })
  responsibilityCenterId?: string | null;

  @ApiProperty({ example: '2026-08-28' })
  documentDate: string;

  @ApiProperty({ example: 'EMP-0017' })
  partyCode: string;

  @ApiProperty({ example: 'Maria Santos' })
  partyName: string;

  @ApiPropertyOptional({ description: 'Requestor Party code.' })
  requestorCode?: string;

  @ApiPropertyOptional({ description: 'Requestor name.' })
  requestorName?: string;

  @ApiPropertyOptional({ description: 'Particulars.' })
  particulars?: string;

  @ApiPropertyOptional({ description: 'Approved amount when approval amounts are enabled.' })
  approvedAmount?: string | null;

  @ApiPropertyOptional({ example: 'IMPL-PROJ' })
  projectCode?: string;

  @ApiPropertyOptional({ example: 'Implementation Projects' })
  projectName?: string;

  @ApiPropertyOptional({ example: 'Implementation Projects' })
  projectRef?: string;

  @ApiPropertyOptional({ description: 'Default disbursement type ID' })
  disbursementTypeId?: string | null;

  @ApiPropertyOptional({ description: 'Disbursement type name snapshot' })
  disbursementTypeSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Disbursement type name' })
  disbursementType?: string | null;

  @ApiPropertyOptional({ description: 'Linked chart account ID' })
  disbursementAccountId?: string | null;

  @ApiPropertyOptional({ description: 'Legacy credit account ID alias' })
  creditAccountId?: string | null;

  @ApiProperty({ example: '1010103000' })
  accountCode: string;

  @ApiProperty({ example: 'Cash Advance - Employees' })
  accountTitle: string;

  @ApiProperty({ example: 'Operations' })
  costCenter: string;

  @ApiPropertyOptional({ example: 'PHP' })
  currency?: string;

  @ApiPropertyOptional({ example: '1.0000' })
  exchangeRate?: string | number;

  @ApiProperty({ example: 12500.0 })
  amount: number;

  @ApiProperty({ example: 'Batch remarks' })
  remarks: string;

  @ApiPropertyOptional({ example: 'Check' })
  paymentMethod?: string | null;

  @ApiPropertyOptional()
  fromBankId?: string | null;

  @ApiPropertyOptional()
  fromAccountNo?: string | null;

  @ApiPropertyOptional()
  toBank?: string | null;

  @ApiPropertyOptional()
  toAccountNo?: string | null;

  @ApiProperty({ enum: CashAdvanceStatus, example: CashAdvanceStatus.DRAFT })
  status: CashAdvanceStatus;

  @ApiPropertyOptional({ description: 'An active Cash Voucher or Disbursement Voucher uses this Cash Advance.' })
  hasActiveVoucherUsage?: boolean;

  @ApiPropertyOptional({ description: 'Derived status shown on the Cash Advance list.' })
  displayStatus?: string;

  @ApiPropertyOptional({ description: 'Aggregate liquidation progress derived from posted evidence.' })
  liquidationProgress?: string;

  @ApiPropertyOptional({ description: 'Derived settlement status.' })
  settlementStatus?: string;

  @ApiPropertyOptional({ description: 'Whether this request is eligible for manual closure by the current user.' })
  canManuallyClose?: boolean;

  @ApiPropertyOptional({ description: 'Remaining refund or reimbursement amount in transaction currency.' })
  settlementOutstanding?: string | null;

  @ApiPropertyOptional({ type: () => CreateCashAdvanceDto })
  formValues?: CreateCashAdvanceDto;

  @ApiPropertyOptional()
  createdAt?: string;

  @ApiPropertyOptional()
  createdBy?: string;

  @ApiPropertyOptional()
  updatedAt?: string;

  @ApiPropertyOptional()
  updatedBy?: string;
}

export class CashAdvanceListResponseDto {
  @ApiProperty({ type: () => [CashAdvanceRecordResponseDto] })
  data: CashAdvanceRecordResponseDto[];

  @ApiProperty({ type: () => CashAdvancePaginationMetaDto })
  meta: CashAdvancePaginationMetaDto;
}

export class CashAdvanceSingleResponseDto {
  @ApiProperty({ type: () => CashAdvanceRecordResponseDto })
  data: CashAdvanceRecordResponseDto;
}

export class GetCashAdvanceEmployeeBalancesQueryDto {
  @ApiProperty({ description: 'Comma-separated employee Party codes.', example: 'EMP-001,EMP-002' })
  @IsString()
  partyCodes!: string;

  @ApiPropertyOptional({ description: 'Selected Cash Advance Type ID; required for TYPE-sourced limits.' })
  @IsOptional()
  @IsString()
  cashAdvanceTypeId?: string;

  @ApiPropertyOptional({ description: 'Branch unit used to resolve Module Settings.' })
  @IsOptional()
  @IsString()
  branchUnitId?: string;

  @ApiPropertyOptional({ description: 'Cash Advance being edited; excluded from outstanding usage.' })
  @IsOptional()
  @IsString()
  excludeId?: string;
}

export class CashAdvanceEmployeeBalanceDto {
  @ApiProperty() partyId!: string;
  @ApiProperty() partyCode!: string;
  @ApiProperty() partyName!: string;
  @ApiProperty({ nullable: true, type: String, description: 'Applicable Cash Advance limit, or null when none applies.' }) limit!: string | null;
  @ApiProperty({ description: 'Outstanding advances counted against the limit.' }) outstanding!: string;
  @ApiProperty({ nullable: true, type: String, description: 'Cash Advance Balance: limit less outstanding, floored at zero.' }) balance!: string | null;
  @ApiProperty({ nullable: true, enum: ['TYPE', 'EMPLOYEE'] }) limitSource!: 'TYPE' | 'EMPLOYEE' | null;
  @ApiProperty() hasActiveAdvance!: boolean;
}

export class CashAdvanceEmployeeBalancesResponseDto {
  @ApiProperty({ type: () => CashAdvanceEmployeeBalanceDto, isArray: true }) records!: CashAdvanceEmployeeBalanceDto[];
}
