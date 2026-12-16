import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { DebitMemoStatusInputValues } from './get-debit-memo-list-query.dto';

export class UpdateDebitMemoStatusDto {
  @ApiProperty({ enum: DebitMemoStatusInputValues, description: 'New status for debit memo' })
  @IsIn(DebitMemoStatusInputValues)
  status!: (typeof DebitMemoStatusInputValues)[number];

  @ApiPropertyOptional({ example: 'Approved by management', description: 'Reason for status update' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;

  @ApiPropertyOptional({
    example: '3',
    description:
      'Credit & Debit Types ID of a new memo type (Debit), when the status update also changes it. An unchanged type is kept even if it was deactivated.',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  creditDebitTypeId?: string;
}
