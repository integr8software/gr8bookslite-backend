import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, MaxLength } from 'class-validator';

export class AnalyzeProjectImportDto {
  @ApiProperty({ type: [String], description: 'Source column headers. No project row values are sent to AI.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  headers!: string[];
}

export type ProjectImportField = 'projectName' | 'projectBudget' | 'address' | 'description' | 'status';

export class AnalyzeProjectImportResponseDto {
  @ApiProperty({ enum: ['ai', 'rules'] })
  assistance!: 'ai' | 'rules';

  @ApiProperty({ type: [String], nullable: true, description: 'Field ID or null for each source column, in order.' })
  mapping!: (ProjectImportField | null)[];
}
