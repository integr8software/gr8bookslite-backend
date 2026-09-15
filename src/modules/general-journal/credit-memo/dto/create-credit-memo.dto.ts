import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsDateString, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { CreditMemoLineDto } from './credit-memo-line.dto';

export class CreateCreditMemoDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  transactionNo?: string | null;

  @IsDateString()
  documentDate!: string;

  @IsString()
  @MaxLength(80)
  partyCode!: string;

  @IsString()
  @MaxLength(255)
  partyName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  rcCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  rcName?: string | null;

  @ApiPropertyOptional({ type: String, example: '1', nullable: true })
  @IsOptional()
  @IsString()
  projectId?: string | null;

  @IsString()
  @MaxLength(150)
  creditMemoType!: string;

  @IsString()
  @MaxLength(10)
  currencyCode!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  exchangeRate!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string | null;

  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => CreditMemoLineDto)
  lines!: CreditMemoLineDto[];
}
