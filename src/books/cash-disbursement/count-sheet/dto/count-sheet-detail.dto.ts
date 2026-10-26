import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CountDenominationItemDto {
  @ApiProperty({ description: 'Denomination value', example: 1000 })
  @Type(() => Number)
  @IsNumber()
  denomination: number;

  @ApiProperty({ description: 'Quantity counted', example: 3 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  quantity: number;

  @ApiProperty({ description: 'Computed amount (denomination * quantity)', example: 3000 })
  @Type(() => Number)
  @IsNumber()
  amount: number;
}

export class CountCheckItemDto {
  @ApiProperty({ description: 'Bank / Payee (defaults to default bank if configured)', example: 'BDO - Makati' })
  @IsString()
  @MaxLength(150)
  bankPayee: string;

  @ApiProperty({ description: 'Check Number', example: '000123' })
  @IsString()
  @MaxLength(50)
  checkNo: string;

  @ApiPropertyOptional({ description: 'Check Date', example: '2026-09-22' })
  @IsOptional()
  @IsDateString()
  checkDate?: string;

  @ApiProperty({ description: 'Check Amount', example: 810 })
  @Type(() => Number)
  @IsNumber()
  amount: number;
}

export class CountVoucherItemDto {
  @ApiPropertyOptional({ description: 'PCV ID', example: '1' })
  @IsOptional()
  @IsString()
  pcvId?: string;

  @ApiProperty({ description: 'PCV Number', example: 'PCV-000012' })
  @IsString()
  @MaxLength(80)
  pcvNo: string;

  @ApiPropertyOptional({ description: 'PCV Date', example: '2026-09-20' })
  @IsOptional()
  @IsDateString()
  pcvDate?: string;

  @ApiPropertyOptional({ description: 'Payee / Particulars', example: 'Office Supplies - Bond Paper' })
  @IsOptional()
  @IsString()
  payeeParticulars?: string;

  @ApiProperty({ description: 'PCV Amount', example: 350 })
  @Type(() => Number)
  @IsNumber()
  amount: number;
}
