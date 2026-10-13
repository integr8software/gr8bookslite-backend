import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class BillingJournalEntryDto {
  @IsOptional()
  @IsIn(['BILL'])
  referenceType?: 'BILL';

  @Transform(({ value }) => transformBillingNumber(value))
  @IsInt()
  @Min(1)
  lineNumber!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  accountId?: string | null;

  @IsString()
  @MaxLength(20)
  accountCode!: string;

  @IsString()
  @MaxLength(250)
  accountTitle!: string;

  @IsString()
  @MaxLength(10)
  currencyCode!: string;

  @Transform(({ value }) => transformBillingNumber(value))
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string | null;

  @Transform(({ value }) => transformBillingNumber(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  debit!: number;

  @Transform(({ value }) => transformBillingNumber(value))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  credit!: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  vatType?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  atcCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  partyCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  partyName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  responsibilityCenterId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsibilityCenter?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  refNo?: string | null;
}

function transformBillingNumber(value: unknown) {
  if (typeof value !== 'string') return value;

  const normalizedValue = value.replace(/,/g, '').trim();
  return normalizedValue ? Number(normalizedValue) : 0;
}
