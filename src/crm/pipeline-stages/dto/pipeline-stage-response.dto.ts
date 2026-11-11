import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PipelineStageDto {
  @ApiProperty({ example: '1' })
  id!: string;

  @ApiProperty({ example: 1 })
  companyId!: number;

  @ApiProperty({ example: 'demo-assessment' })
  code!: string;

  @ApiProperty({ example: 'Demo / Assessment' })
  name!: string;

  @ApiPropertyOptional()
  description?: string | null;

  @ApiProperty({ example: 40 })
  defaultProbability!: number;

  @ApiProperty({ example: 1 })
  sortOrder!: number;

  @ApiPropertyOptional({ example: 'teal' })
  color?: string | null;

  @ApiProperty({ example: false })
  isWon!: boolean;

  @ApiProperty({ example: false })
  isLost!: boolean;

  @ApiProperty({ example: true })
  isActive!: boolean;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;
}

export class PipelineStageListResponseDto {
  @ApiProperty({ type: [PipelineStageDto] })
  items!: PipelineStageDto[];
}

export class PipelineStageResponseDto {
  @ApiProperty({ type: PipelineStageDto })
  item!: PipelineStageDto;
}
