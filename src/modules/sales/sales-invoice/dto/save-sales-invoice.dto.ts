import { Type } from 'class-transformer';
import { IsArray, IsDateString, IsInt, IsNumber, IsObject, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class SaveSalesInvoiceDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @IsString()
  @MaxLength(80)
  transactionNo!: string;

  @IsString()
  @MaxLength(255)
  customerName!: string;

  @IsDateString()
  invoiceDate!: string;

  @IsDateString()
  dueDate!: string;

  @Type(() => Number)
  @IsNumber()
  grossAmount!: number;

  @IsString()
  @MaxLength(40)
  status!: string;

  @IsObject()
  formValues!: Record<string, unknown>;

  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  attachments?: Record<string, unknown>[];
}
