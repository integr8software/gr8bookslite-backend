import { ApiProperty } from '@nestjs/swagger';

export class ChartReplacementBackupDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class LatestChartReplacementResponseDto {
  @ApiProperty({ type: ChartReplacementBackupDto, nullable: true })
  backup!: ChartReplacementBackupDto | null;
}

export class ReplaceChartAccountsResponseDto {
  @ApiProperty({ format: 'uuid' })
  backupId!: string;

  @ApiProperty()
  importedCount!: number;
}

export class RestoreChartReplacementResponseDto {
  @ApiProperty()
  restored!: boolean;
}
