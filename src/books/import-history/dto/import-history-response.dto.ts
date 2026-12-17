import { ApiProperty } from '@nestjs/swagger';

export class ImportHeaderAnalysisResponseDto {
  @ApiProperty({ enum: ['ai', 'rules'] })
  assistance!: 'ai' | 'rules';

  @ApiProperty({ type: 'array', items: { type: 'string', nullable: true } })
  mapping!: (string | null)[];
}

export class ImportHistoryEntryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  fileName!: string;

  @ApiProperty()
  mode!: string;

  @ApiProperty()
  attemptedCount!: number;

  @ApiProperty()
  importedCount!: number;

  @ApiProperty({ type: [String] })
  records!: string[];

  @ApiProperty({ nullable: true })
  failureReason!: string | null;

  @ApiProperty()
  actorName!: string;

  @ApiProperty({ nullable: true })
  actorEmail!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class ImportHistoryListResponseDto {
  @ApiProperty({ type: [ImportHistoryEntryDto] })
  uploads!: ImportHistoryEntryDto[];
}

export class RecordImportHistoryResponseDto {
  @ApiProperty()
  id!: string;
}
