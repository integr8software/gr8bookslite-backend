import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LeadSource, LeadStatus } from '#gr8neo/prisma/crm';

export class LeadItemDto {
  @ApiProperty({ example: '101' })
  id!: string;

  @ApiProperty({ example: 1 })
  companyId!: number;

  @ApiPropertyOptional({ example: 1 })
  branchUnitId?: number | null;

  @ApiProperty({ example: 'LD-2026-00001' })
  leadNo!: string;

  @ApiProperty({ example: 'Acme Corporation' })
  companyName!: string;

  @ApiProperty({ example: 'John Doe' })
  contactPerson!: string;

  @ApiPropertyOptional({ example: 'Purchasing Manager' })
  position?: string | null;

  @ApiPropertyOptional({ example: 'johndoe@acme.com' })
  email?: string | null;

  @ApiPropertyOptional({ example: '+63 917 123 4567' })
  contactNo?: string | null;

  @ApiPropertyOptional({ example: '123 Ayala Ave, Makati City' })
  address?: string | null;

  @ApiProperty({ enum: LeadStatus, example: LeadStatus.NEW })
  status!: LeadStatus;

  @ApiProperty({ enum: LeadSource, example: LeadSource.WEBSITE })
  source!: LeadSource;

  @ApiPropertyOptional({ example: 'Trade Expo 2026' })
  customSource?: string | null;

  @ApiProperty({ example: 50000 })
  estimatedValue!: number;

  @ApiPropertyOptional({ example: 12 })
  assignedToUserId?: number | null;

  @ApiPropertyOptional({ example: 'Maria Santos' })
  assignedToName?: string | null;

  @ApiPropertyOptional()
  qualificationNotes?: string | null;

  @ApiPropertyOptional()
  disqualificationReason?: string | null;

  @ApiPropertyOptional()
  convertedAt?: string | null;

  @ApiPropertyOptional()
  convertedAccountId?: string | null;

  @ApiPropertyOptional()
  convertedContactId?: string | null;

  @ApiPropertyOptional()
  convertedOpportunityId?: string | null;

  @ApiPropertyOptional()
  notes?: string | null;

  @ApiProperty({ example: '2026-10-29T06:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: '2026-10-29T06:00:00.000Z' })
  updatedAt!: string;
}

export class LeadListSummaryDto {
  @ApiProperty({ example: 248 })
  totalLeads!: number;

  @ApiProperty({ example: 84 })
  newLeads!: number;

  @ApiProperty({ example: 86 })
  qualifiedLeads!: number;

  @ApiProperty({ example: 31 })
  unqualifiedLeads!: number;

  @ApiProperty({ example: 500000 })
  totalEstimatedPipelineValue!: number;
}

export class LeadPaginationMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 248 })
  totalItems!: number;

  @ApiProperty({ example: 13 })
  totalPages!: number;
}

export class LeadListResponseDto {
  @ApiProperty({ type: [LeadItemDto] })
  items!: LeadItemDto[];

  @ApiProperty({ type: LeadPaginationMetaDto })
  meta!: LeadPaginationMetaDto;

  @ApiProperty({ type: LeadListSummaryDto })
  summary!: LeadListSummaryDto;
}

export class LeadResponseDto {
  @ApiProperty({ type: LeadItemDto })
  lead!: LeadItemDto;
}
