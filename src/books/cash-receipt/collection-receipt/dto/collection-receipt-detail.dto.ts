import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CollectionReceiptDetailDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  lineNumber!: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  checkNo?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsDateString()
  checkDate?: string | null;

  @ApiProperty({ example: 'Service Revenue', description: 'Collection Type selected in the item row.' })
  @ApiProperty({ maxLength: 250, description: 'Collection Type name, or the account title when the line has no Collection Type.' })
  @IsString()
  @MaxLength(250)
  description!: string;

  @ApiPropertyOptional({ nullable: true, description: 'Account (Chart of Accounts ID) credited by this line, e.g. a Cash Advance refund.' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  accountId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  accountCode?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  accountTitle?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  partyCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  partyName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceNo?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Copy From source document ID' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  billingId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Copy From source document ID' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  billingInvoiceId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Copy From source document ID' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  billingStatementId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Copy From source document ID' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  salesInvoiceId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Copy From source document ID' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  serviceInvoiceId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  vatType?: string | null;

  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  vatPercent!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  cwtCode?: string | null;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  cwtPercent!: number;

  @ApiProperty({ example: 44000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  netAmount!: number;

  @ApiProperty({ example: 6000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  vatAmount!: number;

  @ApiProperty({ example: 1000, description: 'CWT Amount for the collection item.' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  ewtAmount!: number;

  @ApiProperty({ example: 50000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  grossAmount!: number;

  @ApiProperty({ example: 49000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  totalReceived!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsibilityCenter?: string | null;
}
