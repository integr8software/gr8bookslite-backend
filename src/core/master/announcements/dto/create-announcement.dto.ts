import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayUnique, IsArray, IsDateString, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class CreateAnnouncementDto {
  @ApiProperty({ example: 'Upcoming Maintenance Notice' })
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(255)
  title!: string;

  @ApiPropertyOptional({ example: 'Brief summary of the maintenance window.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  summary?: string;

  @ApiProperty({ example: 'We will be undergoing system maintenance on Sunday at 02:00 AM UTC.' })
  @IsString()
  @IsNotEmpty()
  content!: string;

  @ApiPropertyOptional({
    enum: ['RELEASE_NOTE', 'PLANNED_MAINTENANCE', 'OUTAGE_ADVISORY', 'GENERAL'],
    default: 'GENERAL',
  })
  @IsOptional()
  @IsIn(['RELEASE_NOTE', 'PLANNED_MAINTENANCE', 'OUTAGE_ADVISORY', 'GENERAL'])
  category?: 'RELEASE_NOTE' | 'PLANNED_MAINTENANCE' | 'OUTAGE_ADVISORY' | 'GENERAL';

  @ApiPropertyOptional({ enum: ['ALL', 'BOOKS', 'PAYROLL', 'CRM'], default: 'ALL' })
  @IsOptional()
  @IsIn(['ALL', 'BOOKS', 'PAYROLL', 'CRM'])
  targetSystem?: 'ALL' | 'BOOKS' | 'PAYROLL' | 'CRM';

  @ApiPropertyOptional({
    enum: ['EVERYONE', 'SPECIFIC_COMPANIES_ALL', 'SPECIFIC_COMPANIES_ROLE'],
    default: 'EVERYONE',
  })
  @IsOptional()
  @IsIn(['EVERYONE', 'SPECIFIC_COMPANIES_ALL', 'SPECIFIC_COMPANIES_ROLE'])
  audienceScope?: 'EVERYONE' | 'SPECIFIC_COMPANIES_ALL' | 'SPECIFIC_COMPANIES_ROLE';

  @ApiPropertyOptional({ enum: ['ADMIN', 'USER'], nullable: true })
  @IsOptional()
  @IsIn(['ADMIN', 'USER'])
  targetMembershipRole?: 'ADMIN' | 'USER';

  @ApiPropertyOptional({ type: [Number] })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  targetCompanyIds?: number[];

  @ApiPropertyOptional({ enum: ['DRAFT', 'SCHEDULED', 'PUBLISHED'], default: 'DRAFT' })
  @IsOptional()
  @IsIn(['DRAFT', 'SCHEDULED', 'PUBLISHED'])
  status?: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED';

  @ApiPropertyOptional({ type: String, example: '2026-11-10T12:00:00Z' })
  @IsOptional()
  @IsDateString()
  scheduledAt?: string;
}
