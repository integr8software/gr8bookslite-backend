import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class DisbursementVoucherDetailDto {
  @ApiPropertyOptional({ description: 'Line Detail ID', example: '1' })
  @IsString()
  @IsOptional()
  id?: string;

  @ApiProperty({ description: 'Line Number (1-indexed)', example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  lineNumber!: number;

  @ApiPropertyOptional({ description: 'Disbursement Type ID', example: '1' })
  @IsString()
  @IsOptional()
  disbursementTypeId?: string | null;

  @ApiPropertyOptional({ description: 'Disbursement Type Snapshot', example: 'Vendor Payment' })
  @IsString()
  @IsOptional()
  @MaxLength(250)
  disbursementTypeSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Account ID', example: '1' })
  @IsString()
  @IsOptional()
  accountId?: string | null;

  @ApiPropertyOptional({ description: 'Account Code', example: '6001010000' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  accountCode?: string | null;

  @ApiPropertyOptional({ description: 'Account Title / Name', example: 'Office Supplies Expense' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  accountTitle?: string | null;

  @ApiPropertyOptional({ description: 'Particulars', example: 'Office supplies for HQ' })
  @IsString()
  @IsOptional()
  @MaxLength(500)
  particulars?: string | null;

  @ApiPropertyOptional({ description: 'Debit Amount', example: 5000.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  debit?: number;

  @ApiPropertyOptional({ description: 'Credit Amount', example: 0.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  credit?: number;

  @ApiPropertyOptional({ description: 'Gross Amount', example: 5000.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  grossAmount?: number;

  @ApiPropertyOptional({ description: 'Net of VAT Amount', example: 4464.29 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  netOfVatAmount?: number;

  @ApiPropertyOptional({ description: 'VAT Type / Label', example: 'VAT Inclusive' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  vatType?: string | null;

  @ApiPropertyOptional({ description: 'Tax ID for INPUT VAT. Send the selected tax ID when VAT codes are shared by multiple tax records.', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatTypeId?: number | null;

  @ApiPropertyOptional({
    description: 'Legacy VAT code fallback when vatTypeId is absent; resolved among Purchases INPUT VAT records',
    example: 'VAT-IN',
    deprecated: true,
  })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  vatCode?: string | null;

  @ApiPropertyOptional({ description: 'VAT Percent', example: 12.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  vatPercent?: number;

  @ApiPropertyOptional({ description: 'VAT Amount', example: 535.71 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  vatAmount?: number;

  @ApiPropertyOptional({ description: 'ATC Code', example: 'WI158' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  atcCode?: string | null;

  @ApiPropertyOptional({ description: 'Tax ID for EWT/CWT' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcId?: number | null;

  @ApiPropertyOptional({ enum: ['Inclusive', 'Gross Up', 'None'], default: 'Inclusive' })
  @IsOptional()
  @IsIn(['Inclusive', 'Gross Up', 'None'])
  atcTreatment?: 'Inclusive' | 'Gross Up' | 'None';

  @ApiPropertyOptional({ description: 'ATC Rate', example: 1.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  atcRate?: number;

  @ApiPropertyOptional({ description: 'ATC Amount', example: 44.64 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  atcAmount?: number;

  @ApiPropertyOptional({ description: 'Net Payable Amount', example: 4955.36 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  netPayableAmount?: number;

  @ApiPropertyOptional({ description: 'Party ID', example: '1' })
  @IsString()
  @IsOptional()
  partyId?: string | null;

  @ApiPropertyOptional({ description: 'Party Code', example: 'SUP-001' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  partyCode?: string | null;

  @ApiPropertyOptional({ description: 'Party Name', example: 'National Bookstore' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  partyName?: string | null;

  @ApiPropertyOptional({ description: 'Responsibility Center ID', example: '1' })
  @IsString()
  @IsOptional()
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional({ description: 'Responsibility Center Name / Snapshot', example: 'Admin Dept' })
  @IsString()
  @IsOptional()
  @MaxLength(150)
  responsibilityCenter?: string | null;

  @ApiPropertyOptional({ description: 'Reference No shown on the voucher detail', example: 'CA:CA000001' })
  @IsString()
  @IsOptional()
  @MaxLength(120)
  referenceId?: string | null;

  @ApiPropertyOptional({
    description: 'Copy From source: the Cash Advance ID (one source per Cash Advance). Name kept for client compatibility.',
    example: '123',
  })
  @IsString()
  @IsOptional()
  cashAdvanceDetailId?: string | null;

  @ApiPropertyOptional({ description: 'Check Date (YYYY-MM-DD)', example: '2026-06-11' })
  @IsDateString()
  @IsOptional()
  checkDate?: string | null;

  @ApiPropertyOptional({ description: 'Check Number', example: 'CHK-123456' })
  @IsString()
  @IsOptional()
  @MaxLength(80)
  checkNo?: string | null;

  @ApiPropertyOptional({ description: 'Check Status', example: 'Cleared' })
  @IsString()
  @IsOptional()
  @MaxLength(50)
  checkStatus?: string | null;
}
