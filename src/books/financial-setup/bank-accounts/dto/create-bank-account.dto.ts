import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, MaxLength, Min } from 'class-validator';
import { BankAccountType, ChartAccountStatus } from '#gr8neo/prisma/books';

export class CreateBankAccountDto {
  @ApiProperty({ maxLength: 100 })
  @IsString()
  @MaxLength(100)
  bankName!: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  branch?: string;

  @IsOptional()
  @ApiPropertyOptional({ maxLength: 100 })
  @IsString()
  @MaxLength(100)
  accountNumber?: string;

  @ApiPropertyOptional({ maxLength: 250 })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  accountName?: string;

  @ApiProperty({ enum: BankAccountType })
  @IsEnum(BankAccountType)
  accountType!: BankAccountType;

  @ApiProperty({ maxLength: 50 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  seriesStart!: string;

  @ApiProperty({ maxLength: 50 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  seriesEnd!: string;

  @ApiProperty({ minimum: 1 })
  @Transform(({ value }) => toOptionalNumber(value))
  @IsNotEmpty()
  @IsInt()
  @Min(1)
  seriesDigits!: number;

  @ApiProperty({ maxLength: 10 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(10)
  currencyCode!: string;

  @ApiPropertyOptional({ description: 'Rate to the company base currency. Required for a foreign currency; the base currency is always saved as 1.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 6 })
  @IsPositive()
  currencyExchangeRate?: number;

  @ApiPropertyOptional({ description: 'Existing posting chart account to link to the bank.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  coaId?: string;

  // Codes are the company's own (typed codes allow up to 20 characters), so only the length is checked here.
  @ApiPropertyOptional({ maxLength: 20, description: 'Existing posting chart account code; used by imports when coaId is not given.' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  accountCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({ enum: ChartAccountStatus })
  @IsOptional()
  @IsEnum(ChartAccountStatus)
  status?: ChartAccountStatus;
}

function toOptionalNumber(value: unknown) {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  return Number(value);
}
