import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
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
}
