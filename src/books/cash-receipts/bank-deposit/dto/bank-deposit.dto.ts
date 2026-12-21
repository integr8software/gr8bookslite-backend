import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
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

  @ApiPropertyOptional({ description: 'Required when BD numbering is Manual. Ignored in Auto mode.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  depositNo?: string;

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

  @ApiPropertyOptional({ type: 'array', items: { type: 'object' } })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsObject({ each: true })
  attachments?: Record<string, unknown>[];

  @ApiProperty({ type: [BankDepositSourceDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BankDepositSourceDto)
  sources!: BankDepositSourceDto[];
}

export class UpdateBankDepositAttachmentsDto {
  @ApiProperty({ type: 'array', items: { type: 'object' } })
  @IsArray()
  @ArrayMaxSize(10)
  @IsObject({ each: true })
  attachments!: Record<string, unknown>[];
}

export class BankDepositNumberSuggestionResponseDto {
  @ApiProperty({ enum: ['AUTO', 'MANUAL'], description: 'BD transaction number input mode.' })
  inputMode!: 'AUTO' | 'MANUAL';

  @ApiProperty({ description: 'Next available BD number in AUTO mode; empty in MANUAL mode.' })
  transactionNumber!: string;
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

  @ApiProperty()
  accountCode!: string;

  @ApiProperty()
  accountTitle!: string;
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

  @ApiProperty()
  sourceAccountCode!: string;

  @ApiProperty()
  sourceAccountTitle!: string;
}

export class BankDepositItemResponseDto {
  @ApiProperty({ enum: ['OR', 'CR'] })
  sourceType!: 'OR' | 'CR';

  @ApiProperty()
  sourceId!: string;

  @ApiProperty()
  sourceNo!: string;

  @ApiPropertyOptional({ nullable: true })
  partyName!: string | null;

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

  @ApiProperty({ type: 'array', items: { type: 'object' } })
  attachments!: Record<string, unknown>[];

  @ApiProperty({ enum: ['DRAFT', 'FOR_APPROVAL', 'DISAPPROVED', 'POSTED', 'CANCELLED'] })
  status!: string;

  @ApiProperty()
  branchUnitId!: number;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: [BankDepositItemResponseDto] })
  items!: BankDepositItemResponseDto[];
}
