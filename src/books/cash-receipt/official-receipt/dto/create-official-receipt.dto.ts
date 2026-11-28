import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { FundReturnPurpose } from '#gr8neo/prisma/books';
import { ArrayMinSize, IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { OfficialReceiptDetailDto } from './official-receipt-detail.dto';
import { OfficialReceiptJournalEntryDto } from './official-receipt-journal-entry.dto';

export class CreateOfficialReceiptDto {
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

  @IsDateString()
  dueDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  receiptNo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceNo?: string | null;

  @ApiPropertyOptional({ description: 'Service Invoice ID selected through Copy From', example: '15' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  serviceInvoiceId?: string | null;

  @ApiPropertyOptional({ description: 'Cash Advance number selected through refund Copy From', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  cashAdvanceRefundNo?: string;

  @ApiPropertyOptional({ description: 'Fund returned through this receipt (Copy From Fund). Set with fundReturnPurpose.', example: '3', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  fundId?: string | null;

  @ApiPropertyOptional({
    enum: FundReturnPurpose,
    enumName: 'FundReturnPurpose',
    nullable: true,
    description: 'DECREASE lowers the fund allocation; CLOSURE returns all cash of a fund being closed.',
  })
  @IsOptional()
  @IsEnum(FundReturnPurpose)
  fundReturnPurpose?: FundReturnPurpose | null;

  @ApiPropertyOptional({ description: 'PCF/RF Count Sheet whose shortage or overage this receipt settles.', example: '9', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  pcfRfCountSheetId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  partyId?: string | null;

  @IsString()
  @MaxLength(80)
  customerCode!: string;

  @IsString()
  @MaxLength(255)
  customerName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  billToName?: string | null;

  @ApiPropertyOptional({ example: '1', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  paymentId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isMultiCheckNumber?: boolean;

  @ApiPropertyOptional({ example: '1', nullable: true, description: 'Bank Masterfile ID.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  fromBank?: string | null;

  @ApiPropertyOptional({ maxLength: 120, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  toBank?: string | null;

  @ApiPropertyOptional({ maxLength: 120, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  toAccountNo?: string | null;

  @IsString()
  @MaxLength(10)
  currency!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  netAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  vatAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  wvatAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  ewtAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  discountAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  grossAmount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  receivableAccountId?: string | null;

  @IsString()
  @MaxLength(20)
  receivableAccountCode!: string;

  @IsString()
  @MaxLength(250)
  receivableAccountTitle!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OfficialReceiptDetailDto)
  details!: OfficialReceiptDetailDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OfficialReceiptJournalEntryDto)
  journalEntries!: OfficialReceiptJournalEntryDto[];
}
