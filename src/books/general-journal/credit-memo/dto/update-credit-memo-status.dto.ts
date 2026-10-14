import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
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
}
