import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class RevolvingFundReplenishmentDetailDto {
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

  @ApiPropertyOptional({ description: 'Revolving Fund Date', example: '2026-05-21' })
  @IsOptional()
  @IsDateString()
  revolvingFundDate?: string;

  @ApiPropertyOptional({ description: 'Revolving Fund Date alias', example: '2026-05-21' })
  @IsOptional()
  @IsDateString()
  date?: string;

  @ApiPropertyOptional({ description: 'Revolving Fund Number / Voucher Number', example: 'RF-2026-000001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  revolvingFundNo?: string;

  @ApiPropertyOptional({ description: 'Source Revolving Fund ID', example: '1' })
  @IsOptional()
  @IsString()
  revolvingFundId?: string;

  @ApiPropertyOptional({ description: 'Revolving Fund Number alias', example: 'RF-2026-000001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  voucherNo?: string;

  @ApiPropertyOptional({ description: 'Custodian Party ID', example: '1' })
  @IsOptional()
  @IsString()
  custodianPartyId?: string;

  @ApiPropertyOptional({ description: 'Custodian Code Snapshot' })
  @IsOptional()
  @IsString()
  custodianCodeSnapshot?: string;

  @ApiPropertyOptional({ description: 'Custodian Name Snapshot' })
  @IsOptional()
  @IsString()
  custodianNameSnapshot?: string;

  @ApiPropertyOptional({ description: 'Custodian Code alias' })
  @IsOptional()
  @IsString()
  custodianCode?: string;

  @ApiPropertyOptional({ description: 'Custodian Name alias' })
  @IsOptional()
  @IsString()
  custodianName?: string;

  @ApiPropertyOptional({ description: 'Supplier Party ID', example: '2' })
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

  @ApiPropertyOptional({ description: 'Particulars', example: 'Revolving fund replenishment line' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string;

  @ApiPropertyOptional({ description: 'Net of VAT', example: 3125.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  netOfVatAmount?: number;

  @ApiPropertyOptional({ description: 'Gross Amount', example: 3500 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  grossAmount?: number;

  @ApiPropertyOptional({ description: 'Net Payable Amount', example: 3437.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  netPayableAmount?: number;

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

  @ApiPropertyOptional({ description: 'VAT Amount', example: 375.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatAmount?: number;

  @ApiPropertyOptional({ description: 'Tax ID for ATC' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcId?: number | null;

  @ApiPropertyOptional({ description: 'EWT Code', example: 'WC100' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  atcCode?: string;

  @ApiPropertyOptional({ enum: ['Inclusive', 'Gross Up', 'None'], default: 'None' })
  @IsOptional()
  @IsIn(['Inclusive', 'Gross Up', 'None'])
  atcTreatment?: string;

  @ApiPropertyOptional({ description: 'ATC rate', example: 2.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcRate?: number;

  @ApiPropertyOptional({ description: 'ATC Amount', example: 62.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcAmount?: number;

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
