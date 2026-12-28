import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsInt, IsNumber, IsString, MaxLength, Min, ValidateNested } from 'class-validator';

export class BankStatementLineDto {
  @ApiProperty()
  @IsInt()
  @Min(2)
  row!: number;

  @ApiProperty({ format: 'date' })
  @IsDateString()
  date!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(160)
  reference!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  description!: string;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  debit!: number;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  credit!: number;
}

export class SaveBankStatementDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @ApiProperty()
  @IsString()
  bankAccountId!: string;

  @ApiProperty({ format: 'date' })
  @IsDateString()
  endingDate!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(255)
  statementFileName!: string;

  @ApiProperty({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  statementEndingBalance!: number;

  @ApiProperty({ type: [BankStatementLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => BankStatementLineDto)
  lines!: BankStatementLineDto[];
}

export class ClearBankStatementLineDto {
  @ApiProperty()
  @IsString()
  bankDepositId!: string;
}

export class ConfirmBankStatementCheckDto {
  @ApiProperty()
  @IsString()
  voucherId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(80)
  checkNo!: string;
}
