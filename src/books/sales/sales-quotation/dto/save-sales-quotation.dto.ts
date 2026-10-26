import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNotEmpty, IsNumber, IsObject, IsString, MaxLength, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SaveSalesQuotationDto {
  @ApiProperty({ description: 'Active branch unit ID', example: 1, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @ApiProperty({ description: 'Quotation transaction number', example: 'SQ-TMP-000001', maxLength: 80 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  transactionNo!: string;

  @ApiProperty({ description: 'Customer name', example: 'Acme Trading', maxLength: 255 })
  @IsString()
  @MaxLength(255)
  customerName!: string;

  @ApiProperty({ description: 'Quotation date in ISO 8601 format', example: '2026-10-08', format: 'date' })
  @IsDateString()
  quotationDate!: string;

  @ApiProperty({ description: 'Gross quotation amount', example: 12500, minimum: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  grossAmount!: number;

  @ApiProperty({ description: 'Quotation status', example: 'Draft', maxLength: 40 })
  @IsString()
  @MaxLength(40)
  status!: string;

  @ApiProperty({ description: 'Sales quotation form values', type: 'object', additionalProperties: true })
  @IsObject()
  formValues!: Record<string, unknown>;
}
