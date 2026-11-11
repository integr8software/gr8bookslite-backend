import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { CrmPrismaService } from '../../prisma/crm-prisma.service';
import { CreateOpportunityDto } from './dto/create-opportunity.dto';
import { GetOpportunitiesQueryDto } from './dto/get-opportunities-query.dto';
import {
  OpportunityListResponseDto,
  OpportunityResponseDto,
  OpportunityStageSummaryDto,
} from './dto/opportunity-response.dto';
import { UpdateOpportunityDto } from './dto/update-opportunity.dto';
import { mapCrmOpportunityToDto } from './mappers/opportunity.mapper';
import { OpportunityStage, Prisma } from '#gr8neo/prisma/crm';

@Injectable()
export class CrmOpportunitiesService {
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

  private parseBigIntId(id: string): bigint {
    try {
      return BigInt(id);
    } catch {
      throw new BadRequestException('Invalid opportunity ID format.');
    }
  }

  private async generateOpportunityNo(companyId: number): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `OPP-${year}-`;

    const latest = await this.prisma.crmOpportunity.findFirst({
      where: {
        companyId,
        opportunityNo: { startsWith: prefix },
      },
      orderBy: { id: 'desc' },
      select: { opportunityNo: true },
    });

    let nextNumber = 1;
    if (latest && latest.opportunityNo) {
      const match = latest.opportunityNo.slice(prefix.length);
      const parsed = parseInt(match, 10);
      if (!isNaN(parsed)) {
        nextNumber = parsed + 1;
      }
    }

    return `${prefix}${nextNumber.toString().padStart(5, '0')}`;
  }

  async findAll(user: AuthUser, query: GetOpportunitiesQueryDto): Promise<OpportunityListResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const { page = 1, limit = 20, search, stage, stageId, type, assignedToUserId } = query;
    const skip = (page - 1) * limit;

    let stageIdFilter: bigint | undefined;
    if (stageId) {
      try {
        stageIdFilter = BigInt(stageId);
      } catch {
        // ignore invalid bigint
      }
    }

    const where: Prisma.CrmOpportunityWhereInput = {
      companyId,
      deletedAt: null,
      ...(stageIdFilter ? { stageId: stageIdFilter } : {}),
      ...(stage ? { stage } : {}),
      ...(type ? { type } : {}),
      ...(assignedToUserId ? { assignedToUserId } : {}),
      ...(search
        ? {
            OR: [
              { opportunityNo: { contains: search, mode: 'insensitive' } },
              { title: { contains: search, mode: 'insensitive' } },
              { accountName: { contains: search, mode: 'insensitive' } },
              { contactPerson: { contains: search, mode: 'insensitive' } },
              { contactEmail: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total, allCompanyOpps, companyStages] = await Promise.all([
      this.prisma.crmOpportunity.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.crmOpportunity.count({ where }),
      this.prisma.crmOpportunity.findMany({
        where: { companyId, deletedAt: null },
        select: { stage: true, amount: true, probability: true },
      }),
      this.prisma.crmPipelineStage.findMany({
        where: { companyId, isActive: true },
        orderBy: { sortOrder: 'asc' },
      }),
    ]);

    const summary: OpportunityStageSummaryDto = {
      discovery: 0,
      qualification: 0,
      proposal: 0,
      negotiation: 0,
      closedWon: 0,
      closedLost: 0,
      pipelineTotalAmount: 0,
      weightedForecastAmount: 0,
    };

    for (const opp of allCompanyOpps) {
      const amt = Number(opp.amount ?? 0);
      const prob = opp.probability / 100;

      if (opp.stage === OpportunityStage.DISCOVERY) summary.discovery += 1;
      else if (opp.stage === OpportunityStage.QUALIFICATION) summary.qualification += 1;
      else if (opp.stage === OpportunityStage.PROPOSAL) summary.proposal += 1;
      else if (opp.stage === OpportunityStage.NEGOTIATION) summary.negotiation += 1;
      else if (opp.stage === OpportunityStage.CLOSED_WON) summary.closedWon += 1;
      else if (opp.stage === OpportunityStage.CLOSED_LOST) summary.closedLost += 1;

      if (opp.stage !== OpportunityStage.CLOSED_LOST) {
        summary.pipelineTotalAmount += amt;
        summary.weightedForecastAmount += amt * prob;
      }
    }

    const mappedItems = items.map((opp) => {
      const dto = mapCrmOpportunityToDto(opp);
      if (!dto.stageId && companyStages.length > 0) {
        const matched =
          companyStages.find(
            (s) =>
              (dto.customStageName && s.name.toLowerCase() === dto.customStageName.toLowerCase()) ||
              s.code.toLowerCase() === opp.stage.toLowerCase() ||
              (opp.stage === OpportunityStage.DISCOVERY && s.code === 'needs-analysis') ||
              (opp.stage === OpportunityStage.QUALIFICATION && (s.code === 'demo-assessment' || s.code === 'needs-analysis')) ||
              (opp.stage === OpportunityStage.PROPOSAL && s.code === 'quotation-sent') ||
              (opp.stage === OpportunityStage.NEGOTIATION && s.code === 'negotiation') ||
              (opp.stage === OpportunityStage.CLOSED_WON && s.isWon) ||
              (opp.stage === OpportunityStage.CLOSED_LOST && s.isLost),
          ) || companyStages[0];

        dto.stageId = matched.id.toString();
        dto.customStageName = matched.name;
      }
      return dto;
    });

    return {
      items: mappedItems,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
      summary,
    };
  }

  async findById(user: AuthUser, id: string): Promise<OpportunityResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const oppId = this.parseBigIntId(id);

    const opportunity = await this.prisma.crmOpportunity.findFirst({
      where: { id: oppId, companyId, deletedAt: null },
    });

    if (!opportunity) {
      throw new NotFoundException(`Opportunity with ID ${id} not found.`);
    }

    const dto = mapCrmOpportunityToDto(opportunity);
    if (!dto.stageId) {
      const companyStages = await this.prisma.crmPipelineStage.findMany({
        where: { companyId, isActive: true },
        orderBy: { sortOrder: 'asc' },
      });
      if (companyStages.length > 0) {
        const matched =
          companyStages.find(
            (s) =>
              (dto.customStageName && s.name.toLowerCase() === dto.customStageName.toLowerCase()) ||
              s.code.toLowerCase() === opportunity.stage.toLowerCase() ||
              (opportunity.stage === OpportunityStage.DISCOVERY && s.code === 'needs-analysis') ||
              (opportunity.stage === OpportunityStage.QUALIFICATION && (s.code === 'demo-assessment' || s.code === 'needs-analysis')) ||
              (opportunity.stage === OpportunityStage.PROPOSAL && s.code === 'quotation-sent') ||
              (opportunity.stage === OpportunityStage.NEGOTIATION && s.code === 'negotiation') ||
              (opportunity.stage === OpportunityStage.CLOSED_WON && s.isWon) ||
              (opportunity.stage === OpportunityStage.CLOSED_LOST && s.isLost),
          ) || companyStages[0];

        dto.stageId = matched.id.toString();
        dto.customStageName = matched.name;
      }
    }

    return { item: dto };
  }

  async create(user: AuthUser, dto: CreateOpportunityDto): Promise<OpportunityResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const opportunityNo = await this.generateOpportunityNo(companyId);

    // Resolve pipeline stage
    let targetStageId: bigint | null = dto.stageId ? BigInt(dto.stageId) : null;
    let targetCustomStageName: string | null = dto.customStageName?.trim() || null;
    let targetProbability: number = dto.probability !== undefined ? dto.probability : 10;
    let targetStageEnum: OpportunityStage = dto.stage ?? OpportunityStage.DISCOVERY;

    const companyStages = await this.prisma.crmPipelineStage.findMany({
      where: { companyId, isActive: true },
      orderBy: { sortOrder: 'asc' },
    });

    if (targetStageId) {
      const found = companyStages.find((s) => s.id === targetStageId);
      if (found) {
        targetCustomStageName = found.name;
        if (dto.probability === undefined) targetProbability = found.defaultProbability;
        if (found.isWon) targetStageEnum = OpportunityStage.CLOSED_WON;
        else if (found.isLost) targetStageEnum = OpportunityStage.CLOSED_LOST;
      }
    } else if (companyStages.length > 0) {
      const matched =
        companyStages.find(
          (s) =>
            (dto.customStageName && s.name.toLowerCase() === dto.customStageName.toLowerCase()) ||
            s.code.toLowerCase() === dto.stage?.toLowerCase() ||
            (dto.stage === OpportunityStage.DISCOVERY && s.code === 'needs-analysis') ||
            (dto.stage === OpportunityStage.QUALIFICATION && (s.code === 'demo-assessment' || s.code === 'needs-analysis')) ||
            (dto.stage === OpportunityStage.PROPOSAL && s.code === 'quotation-sent') ||
            (dto.stage === OpportunityStage.NEGOTIATION && s.code === 'negotiation') ||
            (dto.stage === OpportunityStage.CLOSED_WON && s.isWon) ||
            (dto.stage === OpportunityStage.CLOSED_LOST && s.isLost),
        ) || companyStages[0];

      targetStageId = matched.id;
      targetCustomStageName = matched.name;
      if (dto.probability === undefined) targetProbability = matched.defaultProbability;
      if (matched.isWon) targetStageEnum = OpportunityStage.CLOSED_WON;
      else if (matched.isLost) targetStageEnum = OpportunityStage.CLOSED_LOST;
    }

    const opportunity = await this.prisma.crmOpportunity.create({
      data: {
        companyId,
        branchUnitId: dto.branchUnitId ?? null,
        opportunityNo,
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        accountName: dto.accountName.trim(),
        contactPerson: dto.contactPerson?.trim() || null,
        contactEmail: dto.contactEmail?.trim() || null,
        contactPhone: dto.contactPhone?.trim() || null,
        stage: targetStageEnum,
        stageId: targetStageId,
        customStageName: targetCustomStageName,
        stageEnteredAt: new Date(),
        productName: dto.productName?.trim() || null,
        type: dto.type ?? undefined,
        amount: dto.amount ?? 0,
        probability: targetProbability,
        expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : null,
        leadId: dto.leadId ? BigInt(dto.leadId) : null,
        assignedToUserId: dto.assignedToUserId ?? user.id,
        assignedToName: dto.assignedToName?.trim() || null,
        notes: dto.notes?.trim() || null,
        createdByUserId: user.id,
        updatedByUserId: user.id,
      },
    });

    return { item: mapCrmOpportunityToDto(opportunity) };
  }

  async update(user: AuthUser, id: string, dto: UpdateOpportunityDto): Promise<OpportunityResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const oppId = this.parseBigIntId(id);

    const existing = await this.prisma.crmOpportunity.findFirst({
      where: { id: oppId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Opportunity with ID ${id} not found.`);
    }

    let parsedStageId: bigint | null | undefined = undefined;
    if (dto.stageId !== undefined) {
      if (!dto.stageId) {
        parsedStageId = null;
      } else {
        try {
          parsedStageId = BigInt(dto.stageId);
        } catch {
          parsedStageId = undefined;
        }
      }
    }

    let targetStageEnum = dto.stage;
    let targetCustomStageName = dto.customStageName;
    let targetProbability = dto.probability;

    if (dto.stageId || dto.customStageName || dto.stage) {
      const companyStages = await this.prisma.crmPipelineStage.findMany({
        where: { companyId, isActive: true },
        orderBy: { sortOrder: 'asc' },
      });

      const matched = companyStages.find(
        (s) =>
          (parsedStageId !== undefined && parsedStageId !== null && s.id === parsedStageId) ||
          (dto.stageId && s.id.toString() === dto.stageId) ||
          (dto.stageId && s.code.toLowerCase() === dto.stageId.toLowerCase()) ||
          (dto.customStageName && s.name.toLowerCase() === dto.customStageName.toLowerCase()) ||
          (dto.stage && s.code.toLowerCase() === dto.stage.toLowerCase()),
      );

      if (matched) {
        parsedStageId = matched.id;
        targetCustomStageName = matched.name;
        if (targetProbability === undefined && (dto.stageId !== undefined || dto.customStageName !== undefined)) {
          targetProbability = matched.defaultProbability;
        }
        if (targetStageEnum === undefined) {
          if (matched.isWon) targetStageEnum = OpportunityStage.CLOSED_WON;
          else if (matched.isLost) targetStageEnum = OpportunityStage.CLOSED_LOST;
          else if (matched.code === 'needs-analysis') targetStageEnum = OpportunityStage.DISCOVERY;
          else if (matched.code === 'demo-assessment' || matched.code === 'scoping') targetStageEnum = OpportunityStage.QUALIFICATION;
          else if (matched.code === 'quotation-sent') targetStageEnum = OpportunityStage.PROPOSAL;
          else if (matched.code === 'negotiation') targetStageEnum = OpportunityStage.NEGOTIATION;
        }
      }
    }

    const isStageChanged =
      (targetStageEnum !== undefined && targetStageEnum !== existing.stage) ||
      (parsedStageId !== undefined && parsedStageId !== existing.stageId) ||
      (targetCustomStageName !== undefined && targetCustomStageName !== existing.customStageName);

    const opportunity = await this.prisma.crmOpportunity.update({
      where: { id: oppId },
      data: {
        title: dto.title?.trim() || undefined,
        description: dto.description !== undefined ? dto.description?.trim() || null : undefined,
        accountName: dto.accountName?.trim() || undefined,
        contactPerson: dto.contactPerson !== undefined ? dto.contactPerson?.trim() || null : undefined,
        contactEmail: dto.contactEmail !== undefined ? dto.contactEmail?.trim() || null : undefined,
        contactPhone: dto.contactPhone !== undefined ? dto.contactPhone?.trim() || null : undefined,
        stage: targetStageEnum ?? undefined,
        stageId: parsedStageId !== undefined ? parsedStageId : undefined,
        customStageName: targetCustomStageName !== undefined ? targetCustomStageName?.trim() || null : undefined,
        stageEnteredAt: isStageChanged ? new Date() : undefined,
        productName: dto.productName !== undefined ? dto.productName?.trim() || null : undefined,
        type: dto.type ?? undefined,
        amount: dto.amount !== undefined ? dto.amount : undefined,
        probability: targetProbability !== undefined ? targetProbability : undefined,
        expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : undefined,
        actualCloseDate: dto.actualCloseDate ? new Date(dto.actualCloseDate) : undefined,
        assignedToUserId: dto.assignedToUserId ?? undefined,
        assignedToName: dto.assignedToName !== undefined ? dto.assignedToName?.trim() || null : undefined,
        winLossReason: dto.winLossReason !== undefined ? dto.winLossReason?.trim() || null : undefined,
        competitionNotes: dto.competitionNotes !== undefined ? dto.competitionNotes?.trim() || null : undefined,
        notes: dto.notes !== undefined ? dto.notes?.trim() || null : undefined,
        updatedByUserId: user.id,
      },
    });

    return { item: mapCrmOpportunityToDto(opportunity) };
  }

  async remove(user: AuthUser, id: string): Promise<{ success: boolean }> {
    const companyId = this.ensureCompanyId(user);
    const oppId = this.parseBigIntId(id);

    const existing = await this.prisma.crmOpportunity.findFirst({
      where: { id: oppId, companyId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Opportunity with ID ${id} not found.`);
    }

    await this.prisma.crmOpportunity.update({
      where: { id: oppId },
      data: {
        deletedAt: new Date(),
        updatedByUserId: user.id,
      },
    });

    return { success: true };
  }
}
