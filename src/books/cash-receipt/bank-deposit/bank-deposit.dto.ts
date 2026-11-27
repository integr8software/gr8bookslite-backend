import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class BankDepositSourceDto {
  @ApiProperty({ enum: ['OR', 'CR'] })
  @IsIn(['OR', 'CR'])
  sourceType!: 'OR' | 'CR';

  @ApiProperty()
  @IsString()
  sourceId!: string;
}

export class CreateBankDepositDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  branchUnitId!: number;

  @ApiProperty()
  @IsDateString()
  depositDate!: string;

  @ApiProperty()
  @IsString()
  bankAccountId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  depositSlipNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;

  @ApiProperty({ type: [BankDepositSourceDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => BankDepositSourceDto)
  sources!: BankDepositSourceDto[];
}
