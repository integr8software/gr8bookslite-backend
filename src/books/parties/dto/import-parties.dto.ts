import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, Min, ValidateNested } from 'class-validator';
import { CreatePartyDto } from './create-party.dto';

export class ImportPartiesDto {
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiProperty({ type: [CreatePartyDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreatePartyDto)
  parties!: CreatePartyDto[];

  /**
   * Accounting Setup only (decision 2026-12-15): employees may come without Employee Payable while the company has no default one yet;
   * Finish creates the Disbursement Types and assigns the default (assignDefaultEmployeePayable).
   */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  deferEmployeePayable?: boolean;
}
