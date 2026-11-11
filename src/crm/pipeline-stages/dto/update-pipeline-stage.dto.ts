import { PartialType } from '@nestjs/swagger';
import { CreatePipelineStageDto } from './create-pipeline-stage.dto';
import { IsBoolean, IsOptional } from 'class-validator';

export class UpdatePipelineStageDto extends PartialType(CreatePipelineStageDto) {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
