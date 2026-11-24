import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ReverseDeliveryReceiptDto {
  @ApiProperty({ description: 'Why the posted delivery receipt is reversed (saved in the audit trail)', example: 'Customer returned the goods.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Enter the reason for reversing this Delivery Receipt.' })
  @MaxLength(500)
  reason!: string;
}
