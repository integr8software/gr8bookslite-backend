import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class BankDepositSourceDto {
  @ApiProperty({ enum: ['OR', 'CR'] })
  @IsIn(['OR', 'CR'])
  sourceType!: 'OR' | 'CR';

  @ApiProperty()
  @IsString()
  sourceId!: string;
}

export class CreateBankDepositDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @ApiProperty()
  @IsDateString()
  depositDate!: string;

  @ApiProperty()
  @IsString()
  bankAccountId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  depositSlipNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;

  @ApiProperty({ type: [BankDepositSourceDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BankDepositSourceDto)
  sources!: BankDepositSourceDto[];
}

export class BankDepositBankResponseDto {
  @ApiProperty({ description: 'Bank account ID as a decimal string.' })
  id!: string;

  @ApiProperty()
  bankName!: string;

  @ApiProperty()
  accountNumber!: string;

  @ApiPropertyOptional({ nullable: true })
  currencyCode!: string | null;
}

export class AvailableBankDepositReceiptResponseDto {
  @ApiProperty({ enum: ['OR', 'CR'] })
  sourceType!: 'OR' | 'CR';

  @ApiProperty()
  sourceId!: string;

  @ApiProperty()
  sourceNo!: string;

  @ApiProperty({ format: 'date' })
  date!: string;

  @ApiProperty()
  party!: string;

  @ApiProperty()
  currencyCode!: string;

  @ApiProperty()
  exchangeRate!: number;

  @ApiProperty()
  amount!: number;

  @ApiProperty()
  sourceAccountId!: string;
}

export class BankDepositItemResponseDto {
  @ApiProperty({ enum: ['OR', 'CR'] })
  sourceType!: 'OR' | 'CR';

  @ApiProperty()
  sourceId!: string;

  @ApiProperty()
  sourceNo!: string;

  @ApiProperty()
  sourceAccountId!: string;

  @ApiProperty()
  sourceAccountCode!: string;

  @ApiProperty()
  sourceAccountTitle!: string;

  @ApiProperty()
  amount!: number;
}

export class BankDepositResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  depositNo!: string;

  @ApiProperty({ format: 'date' })
  depositDate!: string;

  @ApiProperty()
  bankAccountId!: string;

  @ApiProperty()
  bankName!: string;

  @ApiProperty()
  bankAccountNo!: string;

  @ApiProperty()
  bankAccountCode!: string;

  @ApiProperty()
  bankAccountTitle!: string;

  @ApiPropertyOptional({ nullable: true })
  depositSlipNo!: string | null;

  @ApiProperty()
  currencyCode!: string;

  @ApiProperty()
  totalAmount!: number;

  @ApiPropertyOptional({ nullable: true })
  remarks!: string | null;

  @ApiProperty({ enum: ['DRAFT', 'POSTED', 'CANCELLED'] })
  status!: string;

  @ApiProperty()
  branchUnitId!: number;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: [BankDepositItemResponseDto] })
  items!: BankDepositItemResponseDto[];
}
