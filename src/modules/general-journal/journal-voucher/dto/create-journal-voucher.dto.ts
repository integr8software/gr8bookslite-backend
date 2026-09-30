import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsDateString, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { JournalVoucherLineDto } from './journal-voucher-line.dto';

export class CreateJournalVoucherDto {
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

  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => JournalVoucherLineDto)
  lines!: JournalVoucherLineDto[];
}

export class JournalVoucherSourceDetailDto {
  @IsString() @MaxLength(30) source!: string;
  @IsString() @MaxLength(80) voucherNo!: string;
  @IsString() @MaxLength(250) maintenanceTypeName!: string;
  @IsOptional() @IsString() @MaxLength(30) maintenanceTypeSource?: string;
  @IsOptional() @IsString() @MaxLength(30) maintenanceTypeId?: string;
  @IsString() @MaxLength(80) accountCode!: string;
  @IsString() @MaxLength(250) accountTitle!: string;
  @IsOptional() @IsString() @MaxLength(500) particulars?: string;
  @IsNumber() @Type(() => Number) debit!: number;
  @IsNumber() @Type(() => Number) credit!: number;
}
