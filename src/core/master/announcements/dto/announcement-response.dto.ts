import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AnnouncementTargetCompanyDto {
  @ApiProperty({ example: 1 })
  companyId!: number;

  @ApiProperty({ example: 'Acme Corporation' })
  companyName!: string;
}

export class AnnouncementItemResponseDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'Upcoming Maintenance Notice' })
  title!: string;

  @ApiPropertyOptional({ example: 'Brief summary of the maintenance window.', nullable: true })
  summary!: string | null;

  @ApiProperty({ example: 'Full details of the maintenance...' })
  content!: string;

  @ApiProperty({ example: 'PLANNED_MAINTENANCE' })
  category!: string;

  @ApiProperty({ example: 'ALL' })
  targetSystem!: string;

  @ApiProperty({ example: 'EVERYONE' })
  audienceScope!: string;

  @ApiPropertyOptional({ example: 'ADMIN', nullable: true })
  targetMembershipRole!: string | null;

  @ApiProperty({ example: 'PUBLISHED' })
  status!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  scheduledAt!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  publishedAt!: string | null;

  @ApiPropertyOptional({ example: 'Platform Super Admin', nullable: true })
  createdByUserName!: string | null;

  @ApiProperty({ type: [AnnouncementTargetCompanyDto] })
  targetCompanies!: AnnouncementTargetCompanyDto[];

  @ApiProperty({ example: '2026-11-07T12:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: '2026-11-07T12:00:00.000Z' })
  updatedAt!: string;
}

export class AnnouncementStatsResponseDto {
  @ApiProperty({ example: 18 })
  published!: number;

  @ApiProperty({ example: 4 })
  drafts!: number;

  @ApiProperty({ example: 2 })
  scheduled!: number;

  @ApiProperty({ example: 0 })
  archived!: number;

  @ApiProperty({ example: 24 })
  total!: number;
}

export class AnnouncementsListResponseDto {
  @ApiProperty({ type: [AnnouncementItemResponseDto] })
  items!: AnnouncementItemResponseDto[];

  @ApiProperty({ type: AnnouncementStatsResponseDto })
  stats!: AnnouncementStatsResponseDto;

  @ApiProperty({ example: 24 })
  total!: number;

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;
}
