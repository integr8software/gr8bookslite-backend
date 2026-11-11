import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsString } from 'class-validator';

export class ReorderPipelineStagesDto {
  @ApiProperty({ description: 'Ordered list of stage IDs', example: ['1', '2', '3'] })
  @IsArray()
  @IsString({ each: true })
  stageIds!: string[];
}
