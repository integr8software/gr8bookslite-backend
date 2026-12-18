import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class AnalyzeDisbursementImportDto {
  @ApiProperty({ type: [String], description: 'Source column headers. No row values are sent to AI.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  headers!: string[];

  @ApiProperty({ enum: ['DV', 'CV', 'APV', 'PCV', 'OR', 'CR', 'AR', 'PVR'], required: false, default: 'DV' })
  @IsOptional()
  @IsIn(['DV', 'CV', 'APV', 'PCV', 'OR', 'CR', 'AR', 'PVR'])
  moduleCode?: 'DV' | 'CV' | 'APV' | 'PCV' | 'OR' | 'CR' | 'AR' | 'PVR';
}

export type DisbursementImportField = 'disbursementType' | 'party' | 'particulars' | 'amount' | 'reference' | 'responsibilityCenter';

export class AnalyzeDisbursementImportResponseDto {
  @ApiProperty({ enum: ['ai', 'rules'] })
  assistance!: 'ai' | 'rules';

  @ApiProperty({ type: [String], nullable: true })
  mapping!: (DisbursementImportField | null)[];
}
