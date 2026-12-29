import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ProjectMaintenanceStatus } from '#gr8neo/prisma/books';
import { IsEnum, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { normalizeCode, trimString } from '../../../../common/utils/dto-transform.util';

export class CreateProjectMaintenanceDto {
  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @Transform(({ value }) => normalizeCode(value))
  @IsString()
  @MaxLength(80)
  projectCode?: string;

  @ApiProperty({ maxLength: 150 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(150)
  projectName!: string;

  @ApiPropertyOptional({ example: 100000, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999_999.99)
  projectBudget?: number;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(500)
  address?: string;

  @ApiPropertyOptional({ maxLength: 150 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(150)
  projectManager?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ enum: ProjectMaintenanceStatus })
  @IsOptional()
  @IsEnum(ProjectMaintenanceStatus)
  status?: ProjectMaintenanceStatus;
}
