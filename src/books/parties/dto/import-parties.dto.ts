import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { CreatePartyDto } from './create-party.dto';

export class ImportPartyRowDto extends OmitType(CreatePartyDto, ['atcCode'] as const) {
  @ApiPropertyOptional({ maxLength: 1000, nullable: true, description: 'ATC code, alias or income description for tax catalog matching.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  atcCode?: string | null;
}

export class ImportPartiesDto {
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiProperty({ type: [ImportPartyRowDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ImportPartyRowDto)
  parties!: ImportPartyRowDto[];

  /**
   * Accounting Setup only (decision 2026-12-15): employees may come without Employee Payable while the company has no default one yet;
   * Finish creates the Disbursement Types and assigns the default (assignDefaultEmployeePayable).
   */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  deferEmployeePayable?: boolean;
}
