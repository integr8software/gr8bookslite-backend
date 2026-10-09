import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsObject, IsString, MaxLength, Min } from 'class-validator';

export class SaveDeliveryReceiptDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @IsString()
  @MaxLength(255)
  customerName!: string;

  @IsDateString()
  documentDate!: string;

  @IsDateString()
  deliveryDate!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalQuantity!: number;

  @IsObject()
  formValues!: Record<string, unknown>;
}
