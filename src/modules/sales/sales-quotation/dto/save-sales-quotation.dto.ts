import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNotEmpty, IsNumber, IsObject, IsString, MaxLength, Min } from 'class-validator';

export class SaveSalesQuotationDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  transactionNo!: string;

  @IsString()
  @MaxLength(255)
  customerName!: string;

  @IsDateString()
  quotationDate!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  grossAmount!: number;

  @IsString()
  @MaxLength(40)
  status!: string;

  @IsObject()
  formValues!: Record<string, unknown>;
}
