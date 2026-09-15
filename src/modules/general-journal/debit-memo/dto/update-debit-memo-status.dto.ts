import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { DebitMemoStatusInputValues } from './get-debit-memo-list-query.dto';

export class UpdateDebitMemoStatusDto {
  @IsIn(DebitMemoStatusInputValues)
  status!: (typeof DebitMemoStatusInputValues)[number];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}
