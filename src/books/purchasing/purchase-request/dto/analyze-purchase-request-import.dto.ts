import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, MaxLength } from 'class-validator';

export class AnalyzePurchaseRequestImportDto {
  @ApiProperty({ type: [String], description: 'Spreadsheet headers only; detail rows are not sent to AI.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  headers!: string[];
}
