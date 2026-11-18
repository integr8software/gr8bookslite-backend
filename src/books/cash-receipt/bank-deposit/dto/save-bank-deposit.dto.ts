import { IsArray, IsDateString, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class BankDepositSourceDto {
  @IsString()
  sourceType!: string;

  @IsString()
  sourceDetailId!: string;
}

export class SaveBankDepositDto {
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @IsString()
  bankAccountId!: string;

  @IsDateString()
  depositDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  depositSlipNo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BankDepositSourceDto)
  sources!: BankDepositSourceDto[];
}
