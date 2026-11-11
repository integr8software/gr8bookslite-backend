import { BadRequestException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { CrmPrismaService } from '../../prisma/crm-prisma.service';
import {
  CrmDashboardSummaryResponseDto,
  CrmDashboardStageDistributionDto,
  CrmDashboardLeadSourceDto,
  CrmDashboardMonthlyForecastDto,
  CrmDashboardSalesRepDto,
  CrmDashboardTopDealDto,
  CrmDashboardRecentLeadDto,
} from './dto/crm-dashboard-summary.dto';
import { LeadSource, LeadStatus, OpportunityStage } from '#gr8neo/prisma/crm';

const LeadSourceLabelsMap: Record<string, string> = {
  WEBSITE: 'Website',
  FACEBOOK: 'Facebook',
  REFERRAL: 'Referral',
  EMAIL_CAMPAIGN: 'Email Campaign',
  COLD_CALL: 'Cold Call',
  EVENT: 'Event / Expo',
  OTHER: 'Other',
};

@Injectable()
export class CrmDashboardService {
  constructor(private readonly crmPrisma: CrmPrismaService) {}

  private get prisma() {
    return this.crmPrisma.persistence;
  }

  private ensureCompanyId(user: AuthUser): number {
    if (!user.companyId) {
      throw new BadRequestException('Active company context is required.');
    }
    return user.companyId;
  }

  async getSummary(user: AuthUser): Promise<CrmDashboardSummaryResponseDto> {
    const companyId = this.ensureCompanyId(user);

    // Parallel fetch of all CRM data for company
    const [opportunities, leads, stages] = await Promise.all([
      this.prisma.crmOpportunity.findMany({
        where: { companyId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.crmLead.findMany({
        where: { companyId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.crmPipelineStage.findMany({
        where: { companyId, isActive: true },
        orderBy: { sortOrder: 'asc' },
      }),
    ]);

    // Compute Stage Map for color & details
    const stageMap = new Map<string, { name: string; color: string; isWon: boolean; isLost: boolean; defaultProbability: number }>();
    stages.forEach((s) => {
      stageMap.set(s.id.toString(), {
        name: s.name,
        color: s.color,
        isWon: s.isWon,
        isLost: s.isLost,
        defaultProbability: s.defaultProbability,
      });
      stageMap.set(s.name.toLowerCase(), {
        name: s.name,
        color: s.color,
        isWon: s.isWon,
        isLost: s.isLost,
        defaultProbability: s.defaultProbability,
      });
    });

    // 1. KPIs
    let totalPipelineValue = 0;
    let weightedForecast = 0;
    let openOpportunitiesCount = 0;
    let wonDealsCount = 0;
    let wonDealsValue = 0;
    let lostDealsCount = 0;

    const openDealsList: typeof opportunities = [];

    for (const opp of opportunities) {
      const amount = Number(opp.amount ?? 0);
      const prob = opp.probability ?? 10;
      const isWon = opp.stage === OpportunityStage.CLOSED_WON || opp.customStageName === 'Closed Won';
      const isLost = opp.stage === OpportunityStage.CLOSED_LOST || opp.customStageName === 'Closed Lost';

      if (isWon) {
        wonDealsCount++;
        wonDealsValue += amount;
      } else if (isLost) {
        lostDealsCount++;
      } else {
        openOpportunitiesCount++;
        totalPipelineValue += amount;
        weightedForecast += (amount * prob) / 100;
        openDealsList.push(opp);
      }
    }

    const closedDealsTotal = wonDealsCount + lostDealsCount;
    const winRatePercent = closedDealsTotal > 0 ? Math.round((wonDealsCount / closedDealsTotal) * 100) : 0;

    let newLeadsCount = 0;
    let qualifiedLeadsCount = 0;
    for (const lead of leads) {
      if (lead.status === LeadStatus.NEW) newLeadsCount++;
      if (lead.status === LeadStatus.QUALIFIED) qualifiedLeadsCount++;
    }

    // 2. Stage Distribution
    const stageDistributionMap = new Map<string, { count: number; totalAmount: number }>();
    for (const s of stages) {
      stageDistributionMap.set(s.id.toString(), { count: 0, totalAmount: 0 });
    }

    for (const opp of opportunities) {
      const amount = Number(opp.amount ?? 0);
      let targetStageId: string | null = null;

      if (opp.stageId && stageDistributionMap.has(opp.stageId.toString())) {
        targetStageId = opp.stageId.toString();
      } else if (opp.customStageName) {
        const found = stages.find((s) => s.name.toLowerCase() === opp.customStageName?.toLowerCase());
        if (found) targetStageId = found.id.toString();
      }

      if (!targetStageId && stages.length > 0) {
        targetStageId = stages[0].id.toString();
      }

      if (targetStageId) {
        const current = stageDistributionMap.get(targetStageId) ?? { count: 0, totalAmount: 0 };
        stageDistributionMap.set(targetStageId, {
          count: current.count + 1,
          totalAmount: current.totalAmount + amount,
        });
      }
    }

    const stageDistribution: CrmDashboardStageDistributionDto[] = stages.map((s) => {
      const data = stageDistributionMap.get(s.id.toString()) ?? { count: 0, totalAmount: 0 };
      return {
        id: s.id.toString(),
        name: s.name,
        color: s.color,
        count: data.count,
        totalAmount: data.totalAmount,
        defaultProbability: s.defaultProbability,
      };
    });

    // 3. Lead Sources Distribution
    const sourceStats = new Map<string, { count: number; totalVal: number }>();
    for (const lead of leads) {
      const src = lead.source || LeadSource.OTHER;
      const val = Number(lead.estimatedValue ?? 0);
      const curr = sourceStats.get(src) ?? { count: 0, totalVal: 0 };
      sourceStats.set(src, { count: curr.count + 1, totalVal: curr.totalVal + val });
    }

    const totalLeads = leads.length || 1;
    const leadSources: CrmDashboardLeadSourceDto[] = Array.from(sourceStats.entries()).map(([src, stat]) => ({
      source: src,
      label: LeadSourceLabelsMap[src] || src,
      count: stat.count,
      totalEstimatedValue: stat.totalVal,
      percentage: Number(((stat.count / totalLeads) * 100).toFixed(1)),
    }));

    // 4. Monthly Forecast
    const monthlyMap = new Map<string, { label: string; count: number; gross: number; weighted: number }>();
    const monthsAhead = 6;
    const now = new Date();

    for (let i = 0; i < monthsAhead; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      monthlyMap.set(key, { label, count: 0, gross: 0, weighted: 0 });
    }

    for (const opp of openDealsList) {
      if (opp.expectedCloseDate) {
        const close = new Date(opp.expectedCloseDate);
        const key = `${close.getFullYear()}-${String(close.getMonth() + 1).padStart(2, '0')}`;
        const amount = Number(opp.amount ?? 0);
        const prob = opp.probability ?? 10;
        const weighted = (amount * prob) / 100;

        if (monthlyMap.has(key)) {
          const m = monthlyMap.get(key)!;
          m.count++;
          m.gross += amount;
          m.weighted += weighted;
        }
      }
    }

    const monthlyForecast: CrmDashboardMonthlyForecastDto[] = Array.from(monthlyMap.entries()).map(([key, val]) => ({
      monthKey: key,
      monthLabel: val.label,
      count: val.count,
      grossAmount: Math.round(val.gross),
      weightedAmount: Math.round(val.weighted),
    }));

    // 5. Top Sales Reps
    const repMap = new Map<string, { activeDealsCount: number; totalPipeline: number; wonDealsCount: number; wonValue: number }>();
    for (const opp of opportunities) {
      const rep = opp.assignedToName?.trim() || 'Unassigned';
      const amount = Number(opp.amount ?? 0);
      const isWon = opp.stage === OpportunityStage.CLOSED_WON || opp.customStageName === 'Closed Won';
      const isLost = opp.stage === OpportunityStage.CLOSED_LOST || opp.customStageName === 'Closed Lost';

      const stat = repMap.get(rep) ?? { activeDealsCount: 0, totalPipeline: 0, wonDealsCount: 0, wonValue: 0 };
      if (isWon) {
        stat.wonDealsCount++;
        stat.wonValue += amount;
      } else if (!isLost) {
        stat.activeDealsCount++;
        stat.totalPipeline += amount;
      }
      repMap.set(rep, stat);
    }

    const salesReps: CrmDashboardSalesRepDto[] = Array.from(repMap.entries())
      .map(([name, stat]) => ({
        name,
        activeDealsCount: stat.activeDealsCount,
        totalPipeline: stat.totalPipeline,
        wonDealsCount: stat.wonDealsCount,
        wonValue: stat.wonValue,
      }))
      .sort((a, b) => b.totalPipeline + b.wonValue - (a.totalPipeline + a.wonValue))
      .slice(0, 5);

    // 6. Top Closing Deals (Highest value or soonest close date)
    const topClosingDeals: CrmDashboardTopDealDto[] = [...openDealsList]
      .sort((a, b) => {
        // Prioritize deals with close dates, earliest first
        if (a.expectedCloseDate && b.expectedCloseDate) {
          return new Date(a.expectedCloseDate).getTime() - new Date(b.expectedCloseDate).getTime();
        }
        if (a.expectedCloseDate) return -1;
        if (b.expectedCloseDate) return 1;
        return Number(b.amount ?? 0) - Number(a.amount ?? 0);
      })
      .slice(0, 5)
      .map((opp) => {
        let stageName = opp.customStageName || opp.stage;
        let stageColor = 'sky';

        if (opp.stageId && stageMap.has(opp.stageId.toString())) {
          const s = stageMap.get(opp.stageId.toString())!;
          stageName = s.name;
          stageColor = s.color;
        }

        return {
          id: opp.id.toString(),
          opportunityNo: opp.opportunityNo,
          title: opp.title,
          accountName: opp.accountName,
          amount: Number(opp.amount ?? 0),
          probability: opp.probability ?? 10,
          stageName,
          stageColor,
          expectedCloseDate: opp.expectedCloseDate ? opp.expectedCloseDate.toISOString() : null,
          assignedToName: opp.assignedToName,
        };
      });

    // 7. Recent Leads
    const recentLeads: CrmDashboardRecentLeadDto[] = leads.slice(0, 5).map((l) => ({
      id: l.id.toString(),
      leadNo: l.leadNo,
      companyName: l.companyName,
      contactPerson: l.contactPerson,
      estimatedValue: Number(l.estimatedValue ?? 0),
      status: l.status,
      source: LeadSourceLabelsMap[l.source] || l.source,
      createdAt: l.createdAt.toISOString(),
    }));

    return {
      kpis: {
        totalPipelineValue,
        weightedForecast: Math.round(weightedForecast),
        openOpportunitiesCount,
        wonDealsCount,
        wonDealsValue,
        lostDealsCount,
        winRatePercent,
        totalLeadsCount: leads.length,
        newLeadsCount,
        qualifiedLeadsCount,
      },
      stages: stageDistribution,
      leadSources,
      monthlyForecast,
      salesReps,
      topClosingDeals,
      recentLeads,
    };
  }
}
