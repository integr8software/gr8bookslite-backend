import { ApiProperty } from '@nestjs/swagger';

export class CrmDashboardKpisDto {
  @ApiProperty({ example: 5750000 })
  totalPipelineValue!: number;

  @ApiProperty({ example: 3733000 })
  weightedForecast!: number;

  @ApiProperty({ example: 8 })
  openOpportunitiesCount!: number;

  @ApiProperty({ example: 4 })
  wonDealsCount!: number;

  @ApiProperty({ example: 2100000 })
  wonDealsValue!: number;

  @ApiProperty({ example: 1 })
  lostDealsCount!: number;

  @ApiProperty({ example: 80 })
  winRatePercent!: number;

  @ApiProperty({ example: 12 })
  totalLeadsCount!: number;

  @ApiProperty({ example: 6 })
  newLeadsCount!: number;

  @ApiProperty({ example: 4 })
  qualifiedLeadsCount!: number;
}

export class CrmDashboardStageDistributionDto {
  @ApiProperty({ example: 'stage-1' })
  id!: string;

  @ApiProperty({ example: 'Needs Analysis' })
  name!: string;

  @ApiProperty({ example: 'sky' })
  color!: string;

  @ApiProperty({ example: 2 })
  count!: number;

  @ApiProperty({ example: 850000 })
  totalAmount!: number;

  @ApiProperty({ example: 20 })
  defaultProbability!: number;
}

export class CrmDashboardLeadSourceDto {
  @ApiProperty({ example: 'FACEBOOK' })
  source!: string;

  @ApiProperty({ example: 'Facebook' })
  label!: string;

  @ApiProperty({ example: 5 })
  count!: number;

  @ApiProperty({ example: 450000 })
  totalEstimatedValue!: number;

  @ApiProperty({ example: 41.7 })
  percentage!: number;
}

export class CrmDashboardMonthlyForecastDto {
  @ApiProperty({ example: '2026-11' })
  monthKey!: string;

  @ApiProperty({ example: 'Nov 2026' })
  monthLabel!: string;

  @ApiProperty({ example: 3 })
  count!: number;

  @ApiProperty({ example: 1250000 })
  grossAmount!: number;

  @ApiProperty({ example: 875000 })
  weightedAmount!: number;
}

export class CrmDashboardSalesRepDto {
  @ApiProperty({ example: 'Mark Santos' })
  name!: string;

  @ApiProperty({ example: 3 })
  activeDealsCount!: number;

  @ApiProperty({ example: 2450000 })
  totalPipeline!: number;

  @ApiProperty({ example: 2 })
  wonDealsCount!: number;

  @ApiProperty({ example: 1500000 })
  wonValue!: number;
}

export class CrmDashboardTopDealDto {
  @ApiProperty({ example: '1' })
  id!: string;

  @ApiProperty({ example: 'OPP-2026-00001' })
  opportunityNo!: string;

  @ApiProperty({ example: 'ERP Implementation' })
  title!: string;

  @ApiProperty({ example: 'ABC Manufacturing' })
  accountName!: string;

  @ApiProperty({ example: 850000 })
  amount!: number;

  @ApiProperty({ example: 70 })
  probability!: number;

  @ApiProperty({ example: 'Quotation Sent' })
  stageName!: string;

  @ApiProperty({ example: 'purple' })
  stageColor!: string;

  @ApiProperty({ example: '2026-11-20T00:00:00.000Z', nullable: true })
  expectedCloseDate!: string | null;

  @ApiProperty({ example: 'Mark Santos', nullable: true })
  assignedToName!: string | null;
}

export class CrmDashboardRecentLeadDto {
  @ApiProperty({ example: '1' })
  id!: string;

  @ApiProperty({ example: 'LD-2026-00001' })
  leadNo!: string;

  @ApiProperty({ example: 'Kundiman Cafe' })
  companyName!: string;

  @ApiProperty({ example: 'John Paul Oyo' })
  contactPerson!: string;

  @ApiProperty({ example: 100000 })
  estimatedValue!: number;

  @ApiProperty({ example: 'NEW' })
  status!: string;

  @ApiProperty({ example: 'FACEBOOK' })
  source!: string;

  @ApiProperty({ example: '2026-11-03T09:20:00.000Z' })
  createdAt!: string;
}

export class CrmDashboardSummaryResponseDto {
  @ApiProperty({ type: CrmDashboardKpisDto })
  kpis!: CrmDashboardKpisDto;

  @ApiProperty({ type: [CrmDashboardStageDistributionDto] })
  stages!: CrmDashboardStageDistributionDto[];

  @ApiProperty({ type: [CrmDashboardLeadSourceDto] })
  leadSources!: CrmDashboardLeadSourceDto[];

  @ApiProperty({ type: [CrmDashboardMonthlyForecastDto] })
  monthlyForecast!: CrmDashboardMonthlyForecastDto[];

  @ApiProperty({ type: [CrmDashboardSalesRepDto] })
  salesReps!: CrmDashboardSalesRepDto[];

  @ApiProperty({ type: [CrmDashboardTopDealDto] })
  topClosingDeals!: CrmDashboardTopDealDto[];

  @ApiProperty({ type: [CrmDashboardRecentLeadDto] })
  recentLeads!: CrmDashboardRecentLeadDto[];
}
