import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class AccountsPayableVoucherDetailsDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  lineNumber!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  partyId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  expenseAccountId?: string | null;

  @IsString()
  @MaxLength(20)
  expenseAccountCode!: string;

  @IsString()
  @MaxLength(250)
  expenseType!: string;

  @IsString()
  @MaxLength(10)
  currencyCode!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate!: number;

  /** Entered Amount. Under Gross Up it is the amount after EWT; under Inclusive it equals the gross amount. */
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  amount!: number;

  /** Gross Amount computed from the entered Amount by the EWT treatment. Older clients omit it and send the gross as amount. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  grossAmount?: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  netAmount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  vat?: string | null;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  vatPercent!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  vatAmount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  atc?: string | null;

  @IsOptional()
  @IsIn(['Inclusive', 'Gross Up', 'None'])
  atcTreatment?: 'Inclusive' | 'Gross Up' | 'None';

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  atcPercent!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  atcAmount!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  totalAmountDue!: number;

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
  @MaxLength(500)
  particulars?: string | null;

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
  referenceNo?: string | null;

  /** Purchase Order line this row was copied from (Copy From). */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  purchaseOrderEntryId?: string | null;
}
