import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, MaxLength } from 'class-validator';

export type ApproverSetupImportField = 'approvers' | 'condition' | 'type' | 'status' | 'levelName' | 'level' | 'moduleScope' | 'validUntil';

export class AnalyzeApproverSetupImportDto {
  @ApiProperty({ type: [String], description: 'Spreadsheet headers only; approver rows are not sent to AI.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  headers!: string[];
}

export class AnalyzeApproverSetupImportResponseDto {
  @ApiProperty({ enum: ['ai', 'rules'] })
  assistance!: 'ai' | 'rules';

  @ApiProperty({ type: [String], nullable: true })
  mapping!: (ApproverSetupImportField | null)[];
}
