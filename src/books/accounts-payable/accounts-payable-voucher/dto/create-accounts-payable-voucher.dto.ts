import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { AccountsPayableVoucherDetailsDto } from './accounts-payable-voucher-details.dto';
import { JournalEntryDto } from './journal-entry.dto';

export const AccountsPayableVoucherPayableTypeInputValues = [
  'TRADE_PAYABLE',
  'NON_TRADE_PAYABLE',
  'EMPLOYEE_PAYABLE',
  'TAX_PAYABLE',
  'ACCRUED_PAYABLE',
  'Trade Payable',
  'Non-Trade Payable',
  'Employee Payable',
  'Tax Payable',
  'Accrued Payable',
] as const;

export class AccountsPayableVoucherPaymentScheduleDto {
  @ApiProperty({ maxLength: 100 }) @IsString() @MaxLength(100) id!: string;
  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) installmentNo!: number;
  @ApiProperty({ type: String, format: 'date' }) @IsDateString() dueDate!: string;
  @ApiProperty({ minimum: 0 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) percentage!: number;
  @ApiProperty({ minimum: 0 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) amount!: number;
  @ApiProperty({ maxLength: 250 }) @IsString() @MaxLength(250) remarks!: string;
}

export class CreateAccountsPayableVoucherDto {
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiPropertyOptional({ maxLength: 80, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  transactionNo?: string | null;

  @IsDateString()
  documentDate!: string;

  @ApiPropertyOptional({ maxLength: 120, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  supplierInvoiceNo?: string | null;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @IsDateString()
  supplierInvoiceDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  partyId?: string | null;

  @IsString()
  @MaxLength(80)
  partyCode!: string;

  @IsString()
  @MaxLength(255)
  partyName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  contactPerson?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  contactNo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  projectCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  projectName?: string | null;

  @ApiPropertyOptional({ example: '1', maxLength: 40, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional({ example: 'Admin Department', maxLength: 150, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsibilityCenter?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  currency?: string | null;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  amount!: number;

  @IsString()
  @MaxLength(40)
  termId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  terms?: string | null;

  @IsDateString()
  dueDate!: string;

  @ApiPropertyOptional({ type: () => [AccountsPayableVoucherPaymentScheduleDto], nullable: true })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AccountsPayableVoucherPaymentScheduleDto)
  paymentSchedules?: AccountsPayableVoucherPaymentScheduleDto[] | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceNo?: string | null;

  /** Purchase Order this voucher was copied from (Copy From). */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  purchaseOrderId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  creditAccountId?: string | null;

  @IsString()
  @MaxLength(20)
  creditAccountCode!: string;

  @IsString()
  @MaxLength(250)
  creditAccountTitle!: string;

  @IsIn(AccountsPayableVoucherPayableTypeInputValues)
  payableType!: (typeof AccountsPayableVoucherPayableTypeInputValues)[number];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AccountsPayableVoucherDetailsDto)
  details!: AccountsPayableVoucherDetailsDto[];

  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => JournalEntryDto)
  journalEntries!: JournalEntryDto[];
}
