import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsDateString, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, IsNotEmpty, ValidateNested } from 'class-validator';
import { CreditMemoLineDto } from './credit-memo-line.dto';

export class CreateCreditMemoDto {
  @ApiPropertyOptional({ example: 1, description: 'Branch unit ID' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiPropertyOptional({ example: 'CM-2026-0001', description: 'Transaction number' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  transactionNo?: string | null;

  @ApiProperty({ example: '2026-09-15', description: 'Document date (YYYY-MM-DD)' })
  @IsDateString()
  documentDate!: string;

  @ApiProperty({ example: 'CUST001', description: 'Party code' })
  @IsString()
  @MaxLength(80)
  partyCode!: string;

  @ApiProperty({ example: 'ACME Corp', description: 'Party name' })
  @IsString()
  @MaxLength(255)
  partyName!: string;

  @ApiPropertyOptional({ example: 'HO', description: 'Responsibility center code' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  rcCode?: string | null;

  @ApiPropertyOptional({ example: 'Head Office', description: 'Responsibility center name' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  rcName?: string | null;

  @ApiPropertyOptional({ type: String, example: '1', nullable: true, description: 'Project ID' })
  @IsOptional()
  @IsString()
  projectId?: string | null;

  @ApiProperty({ example: '3', description: 'Credit & Debit Types ID of the memo type (Credit); its name is kept on the memo.' })
  @IsString()
  @IsNotEmpty()
  creditDebitTypeId!: string;

  @ApiProperty({ example: 'PHP', description: 'Currency code' })
  @IsString()
  @MaxLength(10)
  currencyCode!: string;

  @ApiProperty({ example: 1, description: 'Exchange rate' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate!: number;

  @ApiPropertyOptional({ example: 'Remarks for credit memo', description: 'Remarks' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;

  @ApiProperty({ type: [CreditMemoLineDto], description: 'Accounting lines' })
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => CreditMemoLineDto)
  lines!: CreditMemoLineDto[];
}
