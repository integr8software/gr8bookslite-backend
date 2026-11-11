import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreatePipelineStageDto {
  @ApiProperty({ description: 'Stage display name', example: 'Demo / Assessment' })
  @IsString()
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({ description: 'Unique stage code or slug', example: 'demo-assessment' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  code?: string;

  @ApiPropertyOptional({ description: 'Stage description or exit criteria' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: 'Default win probability (0-100)', default: 10, example: 40 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  defaultProbability?: number = 10;

  @ApiPropertyOptional({ description: 'Display color or tone', example: 'teal' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  color?: string;

  @ApiPropertyOptional({ description: 'Sort sequence', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number = 0;

  @ApiPropertyOptional({ description: 'Whether this stage represents deals won', default: false })
  @IsOptional()
  @IsBoolean()
  isWon?: boolean = false;

  @ApiPropertyOptional({ description: 'Whether this stage represents deals lost', default: false })
  @IsOptional()
  @IsBoolean()
  isLost?: boolean = false;
}
