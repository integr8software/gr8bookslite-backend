import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { JournalVoucherStatus } from '#gr8neo/prisma/books';
import { JournalVoucherLineDto } from './journal-voucher-line.dto';

export class CreateJournalVoucherDto {
  @ApiPropertyOptional({ description: 'Supporting files and OCR results', type: 'array', items: { type: 'object' } })
  @IsOptional()
  @IsArray()
  attachments?: Record<string, unknown>[];

  @ApiPropertyOptional({ enum: [JournalVoucherStatus.DRAFT, JournalVoucherStatus.FOR_APPROVAL], default: JournalVoucherStatus.FOR_APPROVAL })
  @IsOptional()
  @IsIn([JournalVoucherStatus.DRAFT, JournalVoucherStatus.FOR_APPROVAL])
  status?: JournalVoucherStatus;

  @ApiPropertyOptional({ description: 'Source details for voucher lines', type: () => [JournalVoucherSourceDetailDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JournalVoucherSourceDetailDto)
  sourceDetails?: JournalVoucherSourceDetailDto[];
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  transactionNo?: string | null;

  @IsDateString()
  documentDate!: string;

  @IsString()
  @MaxLength(10)
  currencyCode!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;

  @ApiPropertyOptional({ description: 'PCF/RF Count Sheet whose shortage or overage this JV settles.', example: '9', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  pcfRfCountSheetId?: string | null;

  @ApiPropertyOptional({ description: 'Project ID', example: '1', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  projectId?: string | null;

  @ApiPropertyOptional({ description: 'Project Code (used when no Project ID is sent)', example: 'PRJ-01', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  projectCode?: string | null;

  @ApiPropertyOptional({ description: 'Project Name snapshot', example: 'Main Office Expansion', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  projectName?: string | null;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => JournalVoucherLineDto)
  lines!: JournalVoucherLineDto[];
}

export class JournalVoucherSourceDetailDto {
  @IsOptional() @IsDateString() date?: string;
  @IsOptional() @IsString() @MaxLength(40) detailId?: string;
  @IsOptional() @IsString() @MaxLength(40) partyId?: string;
  @IsOptional() @IsString() @MaxLength(80) partyCode?: string;
  @IsOptional() @IsString() @MaxLength(40) responsibilityCenterId?: string;

  @ApiPropertyOptional({ description: 'Stable identifier for an editable journal voucher detail row' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  id?: string;

  @ApiProperty({ description: 'Source voucher module', enum: ['CV', 'DV', 'JV'] })
  @IsIn(['CV', 'DV', 'JV'])
  @IsString()
  @MaxLength(30)
  source!: string;

  @ApiProperty({ description: 'Source voucher number', example: 'JV-2026-0001' })
  @IsString()
  @MaxLength(80)
  voucherNo!: string;

  @ApiProperty({ description: 'Maintenance type name', example: 'Consulting Services' })
  @IsString()
  @MaxLength(250)
  maintenanceTypeName!: string;

  @ApiPropertyOptional({ description: 'Maintenance type source', example: 'SERVICE' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  maintenanceTypeSource?: string;

  @ApiPropertyOptional({ description: 'Maintenance type ID', example: '1' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  maintenanceTypeId?: string;

  @ApiProperty({ description: 'Account code', example: '40101' })
  @IsString()
  @MaxLength(80)
  accountCode!: string;

  @ApiProperty({ description: 'Account title', example: 'Service Revenue' })
  @IsString()
  @MaxLength(250)
  accountTitle!: string;

  @ApiPropertyOptional({ description: 'Particulars', example: 'Consulting fee for project' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string;

  @ApiPropertyOptional({ description: 'Gross amount copied from the source voucher' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  grossAmount?: number;

  @ApiPropertyOptional({ description: 'Party name' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  partyName?: string;

  @ApiPropertyOptional({ description: 'VAT type' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  vatType?: string;

  @ApiPropertyOptional({ description: 'VAT percentage' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatPercent?: number;

  @ApiPropertyOptional({ description: 'Net amount before VAT' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  netOfVat?: number;

  @ApiPropertyOptional({ description: 'VAT amount' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  vatAmount?: number;

  @ApiPropertyOptional({ description: 'ATC code' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  atc?: string;

  @ApiPropertyOptional({ description: 'EWT treatment', enum: ['Inclusive', 'Gross Up', 'None'] })
  @IsOptional()
  @IsIn(['Inclusive', 'Gross Up', 'None'])
  atcTreatment?: 'Inclusive' | 'Gross Up' | 'None';

  @ApiPropertyOptional({ description: 'ATC percentage' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcPercent?: number;

  @ApiPropertyOptional({ description: 'ATC amount' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  atcAmount?: number;

  @ApiPropertyOptional({ description: 'Net payable amount' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  netPayableAmount?: number;

  @ApiPropertyOptional({ description: 'Responsibility center' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  responsibilityCenter?: string;

  @ApiPropertyOptional({ description: 'Reference number' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  referenceNo?: string;

  @ApiProperty({ description: 'Debit amount', example: 1500.0 })
  @IsNumber()
  @Type(() => Number)
  debit!: number;

  @ApiProperty({ description: 'Credit amount', example: 0.0 })
  @IsNumber()
  @Type(() => Number)
  credit!: number;
}
