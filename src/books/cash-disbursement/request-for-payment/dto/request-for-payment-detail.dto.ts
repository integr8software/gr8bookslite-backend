import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';

export class RequestForPaymentDetailDto {
  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiPropertyOptional({ example: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  lineNumber?: number;

  @ApiPropertyOptional({ example: '2026-09-14' })
  @IsOptional()
  @IsDateString()
  date?: string;

  @ApiPropertyOptional({ example: '81', description: 'Copied Purchase Order line ID (Copy From PO). At most one source per line.' })
  @IsOptional()
  @Matches(/^[1-9]\d*$/)
  purchaseOrderEntryId?: string;

  @ApiPropertyOptional({ example: '81', description: 'Copied Accounts Payable Voucher line ID (Copy From APV). At most one source per line.' })
  @IsOptional()
  @Matches(/^[1-9]\d*$/)
  accountsPayableVoucherDetailId?: string;

  @ApiPropertyOptional({ example: 'Office equipment purchase', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string;

  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  responsibilityCenterId?: string;

  @ApiPropertyOptional({ example: 'RC-OPS', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  responsibilityCenterCode?: string;

  @ApiPropertyOptional({ example: 'Operations', maxLength: 150 })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsibilityCenter?: string;

  @ApiPropertyOptional({ example: '12', description: 'Supplier/payee party ID. Defaults to the header payee; ignored on copied lines.' })
  @IsOptional()
  @IsString()
  partyId?: string;

  @ApiPropertyOptional({ example: 'S000041', maxLength: 80, description: 'Supplier/payee code, used when partyId is not supplied' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  supplierCode?: string;

  @ApiPropertyOptional({ example: 'Pacific Office Solutions, Inc.', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  supplierName?: string;

  @ApiPropertyOptional({ example: '7', description: 'Disbursement Type (EXPENSE default account) ID' })
  @IsOptional()
  @IsString()
  disbursementTypeId?: string;

  @ApiPropertyOptional({ example: 'Office Supplies', maxLength: 250, description: 'Disbursement Type name, used when the ID is not supplied' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  disbursementType?: string;

  @ApiPropertyOptional({ example: 3, description: 'Input VAT tax ID' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatTypeId?: number;

  @ApiPropertyOptional({ example: 'V3', maxLength: 80, description: 'Input VAT tax code, used when the ID is not supplied' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  vatType?: string;

  @ApiPropertyOptional({ example: 9, description: 'EWT tax ID' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcId?: number;

  @ApiPropertyOptional({ example: 'WC 158', maxLength: 80, description: 'EWT code, used when the ID is not supplied' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  atcCode?: string;

  @ApiPropertyOptional({ example: 12500, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  amount?: number;

  @ApiPropertyOptional({ enum: ['Inclusive', 'Gross Up', 'None'], default: 'None' })
  @IsOptional()
  @IsIn(['Inclusive', 'Gross Up', 'None'])
  atcTreatment?: 'Inclusive' | 'Gross Up' | 'None';

  @ApiPropertyOptional({ example: 250, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  atcAmount?: number;

  @ApiPropertyOptional({ example: 12500, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  grossAmount?: number;

  @ApiPropertyOptional({ example: 12250, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalAmount?: number;

  @ApiPropertyOptional({ example: 'Urgent request', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}
