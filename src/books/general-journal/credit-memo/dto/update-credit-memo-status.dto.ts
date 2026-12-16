import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { CreditMemoStatusInputValues } from './get-credit-memo-list-query.dto';

export class UpdateCreditMemoStatusDto {
  @ApiProperty({ enum: CreditMemoStatusInputValues, description: 'New status for credit memo' })
  @IsIn(CreditMemoStatusInputValues)
  status!: (typeof CreditMemoStatusInputValues)[number];

  @ApiPropertyOptional({ example: 'Approved by management', description: 'Reason for status update' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;

  @ApiPropertyOptional({
    example: '3',
    description:
      'Credit & Debit Types ID of a new memo type (Credit), when the status update also changes it. An unchanged type is kept even if it was deactivated.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  creditDebitTypeId?: string;
}
