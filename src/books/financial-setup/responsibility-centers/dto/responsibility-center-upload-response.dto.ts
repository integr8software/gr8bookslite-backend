import { ApiProperty } from '@nestjs/swagger';

export class UploadedResponsibilityCenterDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;
}

export class ResponsibilityCenterUploadEntryDto {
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

  @ApiProperty({ type: [UploadedResponsibilityCenterDto] })
  centers!: UploadedResponsibilityCenterDto[];

  @ApiProperty({ nullable: true })
  failureReason!: string | null;

  @ApiProperty()
  actorName!: string;

  @ApiProperty({ nullable: true })
  actorEmail!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class ResponsibilityCenterUploadHistoryResponseDto {
  @ApiProperty({ type: [ResponsibilityCenterUploadEntryDto] })
  uploads!: ResponsibilityCenterUploadEntryDto[];
}

export class RecordResponsibilityCenterUploadResponseDto {
  @ApiProperty()
  id!: string;
}
