import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class PurchaseJournalLineDto {
  @ApiPropertyOptional({ description: 'Client row id, echoed back for UI row tracking.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  id?: string | null;

  @ApiProperty({ example: '6100', description: 'Posting account code' })
  @IsString()
  @MaxLength(20)
  accountCode!: string;

  @ApiPropertyOptional({ example: 'Office Supplies Expense' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  accountTitle?: string | null;

  @ApiProperty({ example: 1000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  debit!: number;

  @ApiProperty({ example: 0 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  credit!: number;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  partyCode?: string | null;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  partyName?: string | null;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  vatType?: string | null;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  atcCode?: string | null;

  @ApiPropertyOptional({ maxLength: 150, description: 'Responsibility center name' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsibilityCenter?: string | null;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string | null;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  refNo?: string | null;
}
