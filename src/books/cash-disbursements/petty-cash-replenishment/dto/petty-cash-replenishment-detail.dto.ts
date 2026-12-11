import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class PettyCashReplenishmentDetailDto {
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

  @ApiPropertyOptional({ description: 'Petty Cash Date', example: '2026-05-21' })
  @IsOptional()
  @IsDateString()
  pettyCashDate?: string;

  @ApiPropertyOptional({ description: 'Petty Cash Date alias', example: '2026-05-21' })
  @IsOptional()
  @IsDateString()
  date?: string;

  @ApiPropertyOptional({ description: 'Petty Cash Voucher Number', example: 'PCV-2026-000001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  pettyCashNo?: string;

  @ApiPropertyOptional({ description: 'Source Petty Cash Voucher ID', example: '1' })
  @IsOptional()
  @IsString()
  pettyCashVoucherId?: string;

  @ApiPropertyOptional({ description: 'Petty Cash Number alias', example: 'PCV-2026-000001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  voucherNo?: string;

  @ApiPropertyOptional({ description: 'Custodian Party ID', example: '1' })
  @IsOptional()
  @IsString()
  custodianPartyId?: string;

  @ApiPropertyOptional({ description: 'PCV Custodian Code Snapshot', example: 'EMP-001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  custodianCodeSnapshot?: string;

  @ApiPropertyOptional({ description: 'PCV Custodian Name Snapshot', example: 'Juan Dela Cruz' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  custodianNameSnapshot?: string;

  @ApiPropertyOptional({ description: 'PCV Custodian Code alias', example: 'EMP-001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  custodianCode?: string;

  @ApiPropertyOptional({ description: 'PCV Custodian Name alias', example: 'Juan Dela Cruz' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  custodianName?: string;

  @ApiPropertyOptional({ description: 'Supplier Party ID', example: '1' })
  @IsOptional()
  @IsString()
  supplierPartyId?: string;

  @ApiPropertyOptional({ description: 'Supplier Code Snapshot', example: 'SUP-001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  supplierCodeSnapshot?: string;

  @ApiPropertyOptional({ description: 'Supplier Name Snapshot', example: 'Office Supplies Inc' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  supplierNameSnapshot?: string;

  @ApiPropertyOptional({ description: 'Supplier Code alias', example: 'SUP-001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  supplierCode?: string;

  @ApiPropertyOptional({ description: 'Supplier Name alias', example: 'Office Supplies Inc' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  supplierName?: string;

  @ApiPropertyOptional({ description: 'Disbursement Type ID', example: '1' })
  @IsOptional()
  @IsString()
  disbursementTypeId?: string;

  @ApiPropertyOptional({ description: 'Disbursement Type Snapshot' })
  @IsOptional()
  @IsString()
  disbursementTypeSnapshot?: string;

  @ApiPropertyOptional({ description: 'Disbursement Account ID', example: '2' })
  @IsOptional()
  @IsString()
  disbursementAccountId?: string;

  @ApiPropertyOptional({ description: 'Account Code Snapshot' })
  @IsOptional()
  @IsString()
  accountCodeSnapshot?: string;

  @ApiPropertyOptional({ description: 'Account Title Snapshot' })
  @IsOptional()
  @IsString()
  accountTitleSnapshot?: string;

  @ApiPropertyOptional({ description: 'Disbursement Type name alias' })
  @IsOptional()
  @IsString()
  disbursementType?: string;

  @ApiPropertyOptional({ description: 'Particulars', example: 'Stationery and supplies' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string;

  @ApiPropertyOptional({ description: 'Gross amount before EWT/CWT', example: 2500.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  grossAmount?: number;

  @ApiPropertyOptional({ description: 'Net of VAT', example: 2232.14 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  netOfVatAmount?: number;

  @ApiPropertyOptional({ description: 'Tax ID for INPUT VAT; stored as vatTypeId' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatTypeId?: number | null;

  @ApiPropertyOptional({ description: 'Legacy VAT code fallback when vatTypeId is absent', example: 'VAT Inclusive', deprecated: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  vatType?: string;

  @ApiPropertyOptional({ description: 'VAT Percent', example: 12.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatPercent?: number;

  @ApiPropertyOptional({ description: 'VAT Amount', example: 267.86 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatAmount?: number;

  @ApiPropertyOptional({ description: 'Tax ID for ATC; stored as atcId' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcId?: number | null;

  @ApiPropertyOptional({ enum: ['Inclusive', 'Gross Up', 'None'], default: 'Inclusive' })
  @IsOptional()
  @IsIn(['Inclusive', 'Gross Up', 'None'])
  atcTreatment?: string;

  @ApiPropertyOptional({ description: 'ATC code fallback when atcId is absent', example: 'WC100', deprecated: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  atcCode?: string;

  @ApiPropertyOptional({ description: 'ATC rate', example: 2.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcRate?: number;

  @ApiPropertyOptional({ description: 'ATC amount', example: 44.64 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcAmount?: number;

  @ApiPropertyOptional({ description: 'Net Payable Amount (gross amount less EWT/CWT)', example: 2500.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  netPayableAmount?: number;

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
