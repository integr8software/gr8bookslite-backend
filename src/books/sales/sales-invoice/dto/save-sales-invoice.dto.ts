import { Type } from 'class-transformer';
import { IsArray, IsDateString, IsInt, IsNumber, IsObject, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SaveSalesInvoiceDto {
  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @ApiProperty({ maxLength: 80 })
  @IsString()
  @MaxLength(80)
  transactionNo!: string;

  @ApiProperty({ maxLength: 255 })
  @IsString()
  @MaxLength(255)
  customerName!: string;

  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  invoiceDate!: string;

  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  dueDate!: string;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsNumber()
  grossAmount!: number;

  @ApiProperty({ maxLength: 40 })
  @IsString()
  @MaxLength(40)
  status!: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  @IsObject()
  formValues!: Record<string, unknown>;

  @ApiPropertyOptional({ type: 'array', items: { type: 'object', additionalProperties: true } })
  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  attachments?: Record<string, unknown>[];
}
