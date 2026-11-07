import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class AnnouncementQueryDto {
  @ApiPropertyOptional({ enum: ['ALL', 'DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'], default: 'ALL' })
  @IsOptional()
  @IsIn(['ALL', 'DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'])
  status?: 'ALL' | 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'ARCHIVED';

  @ApiPropertyOptional({ enum: ['ALL', 'BOOKS', 'PAYROLL', 'CRM'], default: 'ALL' })
  @IsOptional()
  @IsIn(['ALL', 'BOOKS', 'PAYROLL', 'CRM'])
  system?: 'ALL' | 'BOOKS' | 'PAYROLL' | 'CRM';

  @ApiPropertyOptional({ enum: ['ALL', 'RELEASE_NOTE', 'PLANNED_MAINTENANCE', 'OUTAGE_ADVISORY', 'GENERAL'] })
  @IsOptional()
  @IsIn(['ALL', 'RELEASE_NOTE', 'PLANNED_MAINTENANCE', 'OUTAGE_ADVISORY', 'GENERAL'])
  category?: 'ALL' | 'RELEASE_NOTE' | 'PLANNED_MAINTENANCE' | 'OUTAGE_ADVISORY' | 'GENERAL';

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ type: Number, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ type: Number, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
