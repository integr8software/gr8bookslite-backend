import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ProjectMaintenanceStatus } from '#gr8neo/prisma/books';
import { trimString } from '../../../../../common/utils/dto-transform.util';

export class CreateProjectTemplateDto {
  @ApiProperty({ maxLength: 150 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'Template name is required.' })
  @MaxLength(150)
  templateName!: string;

  @ApiPropertyOptional({ type: String, maxLength: 150, nullable: true })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(150)
  projectName?: string | null;

  @ApiPropertyOptional({ type: Number, example: 100000, nullable: true, description: 'Null or omitted leaves the project budget blank.' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999_999.99)
  projectBudget?: number | null;

  @ApiPropertyOptional({ type: String, maxLength: 500, nullable: true })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @ApiPropertyOptional({ type: String, maxLength: 500, nullable: true })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ enum: ProjectMaintenanceStatus })
  @IsOptional()
  @IsEnum(ProjectMaintenanceStatus)
  status?: ProjectMaintenanceStatus;
}
