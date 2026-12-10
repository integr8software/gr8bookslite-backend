import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaymentTypeClassification } from '#gr8neo/prisma/books';

export class PaymentTypeLookupQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(PaymentTypeClassification)
  classification?: PaymentTypeClassification;
}
