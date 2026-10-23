import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class DebitMemoLineDto {
  @ApiProperty({ example: 1, description: 'Line number' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  lineNumber!: number;

  @ApiPropertyOptional({ example: '1', description: 'Account ID' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  accountId?: string | null;

  @ApiProperty({ example: '20101010', description: 'Account code' })
  @IsString()
  @MaxLength(20)
  accountCode!: string;

  @ApiPropertyOptional({ example: 'Accounts Payable', description: 'Account title' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  accountTitle?: string | null;

  @ApiPropertyOptional({ example: 'Line particulars', description: 'Particulars' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string | null;

  @ApiPropertyOptional({ example: '1', description: 'Party ID' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  partyId?: string | null;

  @ApiPropertyOptional({ example: 'SUPP001', description: 'Party code' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  partyCode?: string | null;

  @ApiPropertyOptional({ example: 'Supplier Inc', description: 'Party name' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  partyName?: string | null;

  @ApiPropertyOptional({ example: '1', description: 'Responsibility center ID' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional({ example: 'HO', description: 'Responsibility center name' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsibilityCenter?: string | null;

  @ApiPropertyOptional({ example: 'REF001', description: 'Reference number' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  refNo?: string | null;

  @ApiPropertyOptional({ example: 'VAT', description: 'VAT type' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  vatType?: string | null;

  @ApiPropertyOptional({ example: 'WI158', description: 'ATC code' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  atcCode?: string | null;

  @ApiProperty({ example: 100.0, description: 'Debit amount' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  debit!: number;

  @ApiProperty({ example: 0, description: 'Credit amount' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  credit!: number;
}
