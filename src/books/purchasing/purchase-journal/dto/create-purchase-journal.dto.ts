import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsDateString, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { PurchaseJournalLineDto } from './purchase-journal-line.dto';

export class CreatePurchaseJournalDto {
  @ApiPropertyOptional({ description: 'Keep the purchase journal in Draft status.' })
  @IsOptional()
  @IsBoolean()
  saveAsDraft?: boolean;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @Min(1)
  branchUnitId?: number;

  @ApiPropertyOptional({ maxLength: 80, description: 'Required only when PJ numbering is manual.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  transNo?: string | null;

  @ApiProperty()
  @IsDateString()
  journalDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  postingDate?: string | null;

  @ApiProperty({ maxLength: 80, description: 'Supplier party code' })
  @IsString()
  @MaxLength(80)
  partyCode!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  supplierAddress?: string | null;

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  supplierTin?: string | null;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  invoiceNo?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  invoiceDate?: string | null;

  @ApiPropertyOptional({ maxLength: 80, description: 'PO / RR reference' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  referenceNo?: string | null;

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  terms?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dueDate?: string | null;

  @ApiPropertyOptional({ maxLength: 10, default: 'PHP' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  currency?: string | null;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  exchangeRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;

  @ApiProperty({ type: [PurchaseJournalLineDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchaseJournalLineDto)
  lines!: PurchaseJournalLineDto[];
}
