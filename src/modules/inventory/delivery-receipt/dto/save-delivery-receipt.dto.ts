import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsObject, IsString, MaxLength, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SaveDeliveryReceiptDto {
  @ApiProperty({ description: 'Active branch unit ID', example: 1, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @ApiProperty({ description: 'Customer name', example: 'Acme Trading', maxLength: 255 })
  @IsString()
  @MaxLength(255)
  customerName!: string;

  @ApiProperty({ description: 'Document date in ISO 8601 format', example: '2026-10-08', format: 'date' })
  @IsDateString()
  documentDate!: string;

  @ApiProperty({ description: 'Delivery date in ISO 8601 format', example: '2026-10-08', format: 'date' })
  @IsDateString()
  deliveryDate!: string;

  @ApiProperty({ description: 'Total delivered quantity', example: 12, minimum: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalQuantity!: number;

  @ApiProperty({ description: 'Delivery receipt form values', type: 'object', additionalProperties: true })
  @IsObject()
  formValues!: Record<string, unknown>;
}
