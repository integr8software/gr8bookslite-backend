import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OpportunityStage, OpportunityType } from '#gr8neo/prisma/crm';

export class OpportunityItemDto {
  @ApiProperty({ example: '101' })
  id!: string;

  @ApiProperty({ example: 1 })
  companyId!: number;

  @ApiPropertyOptional({ example: 1 })
  branchUnitId?: number | null;

  @ApiProperty({ example: 'OPP-2026-00001' })
  opportunityNo!: string;

  @ApiProperty({ example: 'Enterprise Software License Renewal' })
  title!: string;

  @ApiPropertyOptional()
  description?: string | null;

  @ApiProperty({ enum: OpportunityStage, example: OpportunityStage.DISCOVERY })
  stage!: OpportunityStage;

  @ApiPropertyOptional({ example: '1' })
  stageId?: string | null;

  @ApiPropertyOptional({ example: 'Demo / Assessment' })
  customStageName?: string | null;

  @ApiPropertyOptional({ example: '2026-11-01T00:00:00.000Z' })
  stageEnteredAt?: string | null;

  @ApiPropertyOptional({ example: 'ERP System' })
  productName?: string | null;

  @ApiProperty({ enum: OpportunityType, example: OpportunityType.NEW_BUSINESS })
  type!: OpportunityType;

  @ApiProperty({ example: 150000.0 })
  amount!: number;

  @ApiProperty({ example: 60 })
  probability!: number;

  @ApiPropertyOptional({ example: '2026-12-31T00:00:00.000Z' })
  expectedCloseDate?: string | null;

  @ApiPropertyOptional()
  actualCloseDate?: string | null;

  @ApiProperty({ example: 'Acme Global Corp' })
  accountName!: string;

  @ApiPropertyOptional({ example: 'Jane Smith' })
  contactPerson?: string | null;

  @ApiPropertyOptional({ example: 'jane.smith@acme.com' })
  contactEmail?: string | null;

  @ApiPropertyOptional({ example: '+63 917 123 4567' })
  contactPhone?: string | null;

  @ApiPropertyOptional()
  leadId?: string | null;

  @ApiPropertyOptional({ example: 12 })
  assignedToUserId?: number | null;

  @ApiPropertyOptional({ example: 'John Sales' })
  assignedToName?: string | null;

  @ApiPropertyOptional()
  winLossReason?: string | null;

  @ApiPropertyOptional()
  competitionNotes?: string | null;

  @ApiPropertyOptional()
  notes?: string | null;

  @ApiPropertyOptional({ example: 1 })
  createdByUserId?: number | null;

  @ApiPropertyOptional({ example: 1 })
  updatedByUserId?: number | null;

  @ApiProperty({ example: '2026-10-31T00:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: '2026-10-31T00:00:00.000Z' })
  updatedAt!: string;
}

export class OpportunityListMetaDto {
  @ApiProperty({ example: 10 })
  total!: number;

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 1 })
  totalPages!: number;
}

export class OpportunityStageSummaryDto {
  @ApiProperty({ example: 4 })
  discovery!: number;

  @ApiProperty({ example: 3 })
  qualification!: number;

  @ApiProperty({ example: 2 })
  proposal!: number;

  @ApiProperty({ example: 1 })
  negotiation!: number;

  @ApiProperty({ example: 5 })
  closedWon!: number;

  @ApiProperty({ example: 1 })
  closedLost!: number;

  @ApiProperty({ example: 500000 })
  pipelineTotalAmount!: number;

  @ApiProperty({ example: 250000 })
  weightedForecastAmount!: number;
}

export class OpportunityListResponseDto {
  @ApiProperty({ type: [OpportunityItemDto] })
  items!: OpportunityItemDto[];

  @ApiProperty({ type: OpportunityListMetaDto })
  meta!: OpportunityListMetaDto;

  @ApiProperty({ type: OpportunityStageSummaryDto })
  summary!: OpportunityStageSummaryDto;
}

export class OpportunityResponseDto {
  @ApiProperty({ type: OpportunityItemDto })
  item!: OpportunityItemDto;
}
