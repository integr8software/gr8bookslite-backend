import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, MaxLength } from 'class-validator';

export class AnalyzeJournalVoucherImportDto {
  @ApiProperty({ type: [String], description: 'Spreadsheet headers only; detail rows are not sent to AI.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  headers!: string[];
}

export type JournalVoucherImportField = 'disbursementType' | 'party' | 'particulars' | 'amount';

export class AnalyzeJournalVoucherImportResponseDto {
  @ApiProperty({ enum: ['ai', 'rules'] })
  assistance!: 'ai' | 'rules';

  @ApiProperty({ type: [String], nullable: true })
  mapping!: (JournalVoucherImportField | null)[];
}
