import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class PettyCashVoucherDetailDto {
  @ApiPropertyOptional({ description: 'Line ID', example: '1' })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiPropertyOptional({ description: 'Line Number', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  lineNumber?: number;

  @ApiPropertyOptional({ description: 'Receipt/Disbursement Date', example: '2026-05-21' })
  @IsOptional()
  @IsDateString()
  date?: string;

  @ApiPropertyOptional({ description: 'Receipt/Disbursement Date alias', example: '2026-05-21' })
  @IsOptional()
  @IsDateString()
  itemDate?: string;

  @ApiPropertyOptional({ description: 'Supplier / Party ID', example: '1' })
  @IsOptional()
  @IsString()
  partyId?: string;

  @ApiPropertyOptional({ description: 'Copy From: source Request for Payment ID', example: '12' })
  @IsOptional()
  @IsString()
  requestForPaymentId?: string;

  @ApiPropertyOptional({ description: 'Copy From: source Request for Payment line ID', example: '34' })
  @IsOptional()
  @IsString()
  requestForPaymentDetailId?: string;

  @ApiPropertyOptional({ description: 'Copy From: source Accounts Payable Voucher ID', example: '56' })
  @IsOptional()
  @IsString()
  accountsPayableVoucherId?: string;

  @ApiPropertyOptional({ description: 'Copy From: source Accounts Payable Voucher line ID', example: '78' })
  @IsOptional()
  @IsString()
  accountsPayableVoucherDetailId?: string;

  @ApiPropertyOptional({ description: 'Party Code Snapshot', example: 'SUP-001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  partyCodeSnapshot?: string;

  @ApiPropertyOptional({ description: 'Party Name Snapshot', example: 'Office Depot' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  partyNameSnapshot?: string;

  @ApiPropertyOptional({ description: 'Supplier Code alias', example: 'SUP-001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  supplierCode?: string;

  @ApiPropertyOptional({ description: 'Supplier Name alias', example: 'Office Depot' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  supplierName?: string;

  @ApiPropertyOptional({ description: 'Particulars', example: 'Office supplies replenishment' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string;

  @ApiPropertyOptional({ description: 'Gross Amount', example: 1200.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  grossAmount?: number;

  @ApiPropertyOptional({ description: 'Tax ID for input VAT' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatTypeId?: number | null;

  @ApiPropertyOptional({ description: 'VAT Type', example: 'VAT Inclusive' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  vatType?: string;

  @ApiPropertyOptional({ description: 'VAT Percent', example: 12.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatPercent?: number;

  @ApiPropertyOptional({ description: 'VAT Amount', example: 128.57 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatAmount?: number;

  @ApiPropertyOptional({ description: 'Amount excluding VAT (gross amount less VAT)', example: 1071.43 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  netOfVatAmount?: number;

  @ApiPropertyOptional({ description: 'Tax ID for ATC/CWT' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcId?: number | null;

  @ApiPropertyOptional({ enum: ['Inclusive', 'Gross Up', 'None'], default: 'Inclusive' })
  @IsOptional()
  @IsIn(['Inclusive', 'Gross Up', 'None'])
  atcTreatment?: string;

  @ApiPropertyOptional({ description: 'ATC Code', example: 'WC100' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  atcCode?: string;

  @ApiPropertyOptional({ description: 'ATC Percent', example: 2.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcRate?: number;

  @ApiPropertyOptional({ description: 'ATC Amount', example: 21.43 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcAmount?: number;

  @ApiPropertyOptional({ description: 'Net Amount Payable (gross amount less ATC/CWT)', example: 1178.57 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  netPayableAmount?: number;

  @ApiPropertyOptional({ description: 'Default disbursement type ID', example: '1' })
  @IsOptional()
  @IsString()
  disbursementTypeId?: string;

  @ApiPropertyOptional({ description: 'Disbursement type name snapshot', example: 'Office Supplies' })
  @IsOptional()
  @IsString()
  disbursementTypeSnapshot?: string;

  @ApiPropertyOptional({ description: 'Linked chart account ID', example: '2' })
  @IsOptional()
  @IsString()
  disbursementAccountId?: string;

  @ApiPropertyOptional({ description: 'Account code snapshot', example: '500100' })
  @IsOptional()
  @IsString()
  accountCodeSnapshot?: string;

  @ApiPropertyOptional({ description: 'Account title snapshot', example: 'Office Expenses' })
  @IsOptional()
  @IsString()
  accountTitleSnapshot?: string;

  @ApiPropertyOptional({ description: 'Disbursement type display name', example: 'Office Supplies' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  disbursementType?: string;

  @ApiPropertyOptional({ description: 'Responsibility Center ID', example: '1' })
  @IsOptional()
  @IsString()
  responsibilityCenterId?: string;

  @ApiPropertyOptional({ description: 'Responsibility Center Code', example: 'RC-001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  responsibilityCenterCodeSnapshot?: string;

  @ApiPropertyOptional({ description: 'Responsibility Center Name', example: 'Operations' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsibilityCenterSnapshot?: string;

  @ApiPropertyOptional({ description: 'Responsibility Center Code alias', example: 'RC-001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  responsibilityCenterCode?: string;

  @ApiPropertyOptional({ description: 'Responsibility Center Name alias', example: 'Operations' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsibilityCenter?: string;
}
