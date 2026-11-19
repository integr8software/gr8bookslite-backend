import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNotEmpty, IsNumber, IsObject, IsString, MaxLength, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SaveServiceQuotationDto {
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
  @IsNotEmpty()
  @MaxLength(255)
  customerName!: string;

  @ApiProperty({ format: 'date' })
  @IsDateString()
  quotationDate!: string;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  grossAmount!: number;

  @ApiProperty({ type: 'object', additionalProperties: true })
  @IsObject()
  formValues!: Record<string, unknown>;
}
