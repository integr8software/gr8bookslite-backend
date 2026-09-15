import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CreditMemoStatusInputValues } from './get-credit-memo-list-query.dto';

export class UpdateCreditMemoStatusDto {
  @IsIn(CreditMemoStatusInputValues)
  status!: (typeof CreditMemoStatusInputValues)[number];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}
