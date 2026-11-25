import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class VoidSalesInvoiceDto {
  @ApiProperty({ minLength: 3, maxLength: 500, description: 'Why the issued Sales Invoice is voided. Kept in the void audit.' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
