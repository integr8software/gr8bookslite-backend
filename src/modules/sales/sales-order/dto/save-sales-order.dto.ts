import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsObject, IsString, MaxLength, Min } from 'class-validator';

export class SaveSalesOrderDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @IsString()
  @MaxLength(255)
  customerName!: string;

  @IsDateString()
  orderDate!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  grossAmount!: number;

  @IsObject()
  formValues!: Record<string, unknown>;
}
