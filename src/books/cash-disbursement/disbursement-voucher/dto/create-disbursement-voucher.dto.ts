import { ApiPropertyOptional } from '@nestjs/swagger';
import { FundSourcePurpose, DisbursementVoucherStatus } from '#gr8neo/prisma/books';
import { Type } from 'class-transformer';
import { IsArray, IsDateString, IsEnum, IsInt, IsNumber, IsObject, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { DisbursementVoucherDetailDto } from './disbursement-voucher-detail.dto';
import { JournalEntryDto } from './journal-entry.dto';
import { CashAdvanceReleaseConfirmationDto } from '../../cash-advance/copy-from/dto/cash-advance-release-confirmation.dto';

export class CreateDisbursementVoucherDto {
  @ApiPropertyOptional({ description: 'Branch Unit ID', example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  branchUnitId?: number;

  @ApiPropertyOptional({ description: 'Transaction / Voucher Sequence No', example: 'DV-2026-000001' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  transactionNo?: string | null;

  @ApiPropertyOptional({ description: 'Voucher No (alias for transactionNo)', example: 'DV-2026-000001' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  voucherNo?: string | null;

  @ApiPropertyOptional({ description: 'Document Date in YYYY-MM-DD format', example: '2026-06-11' })
  @IsDateString()
  @IsOptional()
  documentDate?: string;

  @ApiPropertyOptional({ description: 'Payment Due Date in YYYY-MM-DD format', example: '2026-06-11' })
  @IsDateString()
  @IsOptional()
  paymentDueDate?: string;

  @ApiPropertyOptional({ description: 'Party Primary Key ID', example: '1' })
  @IsString()
  @IsOptional()
  @MaxLength(40)
  partyId?: string | null;

  @ApiPropertyOptional({ description: 'Party Code (Vendor/Employee/Customer)', example: 'SUP-001' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  partyCode?: string | null;

  @ApiPropertyOptional({ description: 'Party Name', example: 'National Bookstore' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  partyName?: string | null;

  @ApiPropertyOptional({ description: 'Party Address snapshot', example: '123 Main St, Manila' })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  address?: string | null;

  @ApiPropertyOptional({ description: 'Contact Person snapshot', example: 'Jane Doe' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  contactPerson?: string | null;

  @ApiPropertyOptional({ description: 'Contact Number snapshot', example: '09123456789' })
  @IsString()
  @IsOptional()
  @MaxLength(40)
  contactNo?: string | null;

  @ApiPropertyOptional({ description: 'Chart Account Primary Key ID (Cash/Bank Credit Account)', example: '1' })
  @IsString()
  @IsOptional()
  @MaxLength(40)
  creditAccountId?: string | null;

  @ApiPropertyOptional({ description: 'Credit Account Code', example: '1001010000' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  creditAccountCode?: string;

  @ApiPropertyOptional({ description: 'Credit Account Title', example: 'Cash on Hand' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  creditAccountTitle?: string;

  @ApiPropertyOptional({ description: 'Reference No Snapshot', example: 'REF-001' })
  @IsString()
  @IsOptional()
  @MaxLength(120)
  referenceNoSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Reference No (legacy snapshot alias)', example: 'REF-001' })
  @IsString()
  @IsOptional()
  @MaxLength(120)
  referenceNo?: string | null;

  @ApiPropertyOptional({
    description: 'Cash Advance this voucher reimburses (Cash Advance Reimbursement Copy From). Recorded as the REIMBURSEMENT settlement document.',
    example: '12',
    type: String,
    nullable: true,
  })
  @IsOptional()
  @Matches(/^[1-9]\d*$/)
  cashAdvanceReimbursementId?: string | null;

  @ApiPropertyOptional({
    description: 'Fund this voucher establishes or increases (Copy From Fund). The payee must be the fund custodian and the lines debit the fund account.',
    example: '12',
    type: String,
    nullable: true,
  })
  @IsOptional()
  @Matches(/^[1-9]\d*$/)
  fundId?: string | null;

  @ApiPropertyOptional({ description: 'Purpose of the fund payment; required with fundId', enum: FundSourcePurpose, nullable: true })
  @IsOptional()
  @IsEnum(FundSourcePurpose)
  fundSourcePurpose?: FundSourcePurpose | null;

  @ApiPropertyOptional({ description: 'Voucher Reference No', example: 'APV-2026-0001' })
  @IsString()
  @IsOptional()
  @MaxLength(120)
  voucherReferenceNo?: string | null;

  @ApiPropertyOptional({ description: 'Invoice Reference No', example: 'INV-2026-0001' })
  @IsString()
  @IsOptional()
  @MaxLength(120)
  invoiceReferenceNo?: string | null;

  @ApiPropertyOptional({ description: 'Payment Method (Payment Type name snapshot)', example: 'Check' })
  @IsString()
  @IsOptional()
  @MaxLength(50)
  paymentMethod?: string | null;

  @ApiPropertyOptional({ description: 'Payment Type ID. Payment Type the voucher pays with; the name is saved as Payment Method.', example: '1' })
  @IsString()
  @IsOptional()
  @MaxLength(40)
  paymentTypeId?: string | null;

  @ApiPropertyOptional({ description: 'Payment-specific bank, check, transfer, or payee fields', type: 'object', additionalProperties: true })
  @IsObject()
  @IsOptional()
  paymentDetails?: Record<string, string | boolean | undefined> | null;

  @ApiPropertyOptional({ description: 'Voucher attachment metadata', type: 'array', items: { type: 'object' } })
  @IsArray()
  @IsOptional()
  attachments?: Record<string, unknown>[] | null;

  @ApiPropertyOptional({ description: 'Project ID', example: '1' })
  @IsString()
  @IsOptional()
  @MaxLength(40)
  projectId?: string | null;

  @ApiPropertyOptional({ description: 'Project Code Snapshot', example: 'PRJ-01' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  projectCodeSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Project Name Snapshot', example: 'Main Office Expansion' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  projectNameSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Cost Center snapshot', example: 'CC-01' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  costCenter?: string | null;

  @ApiPropertyOptional({ description: 'Project Code', example: 'PRJ-01' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  projectCode?: string | null;

  @ApiPropertyOptional({ description: 'Project Name', example: 'Main Office Expansion' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  projectName?: string | null;

  @ApiPropertyOptional({ description: 'Prepared By Name', example: 'John Doe' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  preparedBy?: string | null;

  @ApiPropertyOptional({ description: 'Currency Code', example: 'PHP', default: 'PHP' })
  @IsString()
  @IsOptional()
  @MaxLength(10)
  currency?: string | null;

  @ApiPropertyOptional({ description: 'Currency Code (alias)', example: 'PHP' })
  @IsString()
  @IsOptional()
  @MaxLength(10)
  currencyCode?: string | null;

  @ApiPropertyOptional({ description: 'Exchange Rate', example: 1.0, default: 1.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate?: number;

  @ApiPropertyOptional({ description: 'Total Voucher Amount', example: 5000.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  amount?: number;

  @ApiPropertyOptional({ description: 'Remarks / Memo', example: 'Disbursement for supplies' })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  remarks?: string | null;

  @ApiPropertyOptional({ description: 'Voucher Status', enum: DisbursementVoucherStatus, default: DisbursementVoucherStatus.DRAFT })
  @IsEnum(DisbursementVoucherStatus)
  @IsOptional()
  status?: DisbursementVoucherStatus;

  @ApiPropertyOptional({ description: 'Voucher Line Entries / Details', type: () => [DisbursementVoucherDetailDto] })
  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => DisbursementVoucherDetailDto)
  details?: DisbursementVoucherDetailDto[];

  @ApiPropertyOptional({ description: 'Journal Entries', type: () => [JournalEntryDto] })
  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => JournalEntryDto)
  journalEntries?: JournalEntryDto[];

  @ApiPropertyOptional({
    type: () => CashAdvanceReleaseConfirmationDto,
    description: 'Required when an Employee Advance already has another active release; confirms this is an intentional installment.',
  })
  @ValidateNested()
  @Type(() => CashAdvanceReleaseConfirmationDto)
  @IsOptional()
  cashAdvanceReleaseConfirmation?: CashAdvanceReleaseConfirmationDto;
}
