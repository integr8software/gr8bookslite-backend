import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { CrmPrismaService } from '../../prisma/crm-prisma.service';
import { BulkCreateLeadsDto, BulkCreateLeadsResponseDto } from './dto/bulk-create-leads.dto';
import { ConvertLeadDto } from './dto/convert-lead.dto';
import { ConvertLeadResponseDto } from './dto/convert-lead-response.dto';
import { CreateLeadDto } from './dto/create-lead.dto';
import { GetLeadsQueryDto } from './dto/get-leads-query.dto';
import { LeadListResponseDto, LeadResponseDto } from './dto/lead-response.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';
import { mapCrmLeadToDto } from './mappers/lead.mapper';
import { mapCrmOpportunityToDto } from '../opportunities/mappers/opportunity.mapper';
import { LeadStatus, OpportunityStage, OpportunityType } from '#gr8neo/prisma/crm';

@Injectable()
export class CrmLeadsService {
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

  async findAll(user: AuthUser, query: GetLeadsQueryDto): Promise<LeadListResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const { page = 1, limit = 20, search, status, source, assignedToUserId, sortBy = 'createdAt', sortOrder = 'desc' } = query;

    const baseWhere: any = {
      companyId,
      deletedAt: null,
    };

    if (status) {
      baseWhere.status = status;
    }

    if (source) {
      baseWhere.source = source;
    }

    if (assignedToUserId) {
      baseWhere.assignedToUserId = assignedToUserId;
    }

    if (search && search.trim()) {
      const term = search.trim();
      baseWhere.OR = [
        { companyName: { contains: term, mode: 'insensitive' } },
        { contactPerson: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
        { leadNo: { contains: term, mode: 'insensitive' } },
      ];
    }

    const skip = (page - 1) * limit;

    const [items, totalItems, newCount, qualifiedCount, unqualifiedCount, sumAggregate] = await Promise.all([
      this.prisma.crmLead.findMany({
        where: baseWhere,
        skip,
        take: limit,
        orderBy: {
          [sortBy]: sortOrder,
        },
      }),
      this.prisma.crmLead.count({ where: baseWhere }),
      this.prisma.crmLead.count({
        where: { companyId, deletedAt: null, status: LeadStatus.NEW },
      }),
      this.prisma.crmLead.count({
        where: { companyId, deletedAt: null, status: LeadStatus.QUALIFIED },
      }),
      this.prisma.crmLead.count({
        where: { companyId, deletedAt: null, status: LeadStatus.UNQUALIFIED },
      }),
      this.prisma.crmLead.aggregate({
        where: { companyId, deletedAt: null },
        _sum: { estimatedValue: true },
      }),
    ]);

    const totalPages = Math.ceil(totalItems / limit) || 1;

    return {
      items: items.map(mapCrmLeadToDto),
      meta: {
        page,
        limit,
        totalItems,
        totalPages,
      },
      summary: {
        totalLeads: totalItems,
        newLeads: newCount,
        qualifiedLeads: qualifiedCount,
        unqualifiedLeads: unqualifiedCount,
        totalEstimatedPipelineValue: Number(sumAggregate._sum.estimatedValue ?? 0),
      },
    };
  }

  async findById(user: AuthUser, id: string): Promise<LeadResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const parsedId = this.parseBigIntId(id);

    const lead = await this.prisma.crmLead.findFirst({
      where: {
        id: parsedId,
        companyId,
        deletedAt: null,
      },
    });

    if (!lead) {
      throw new NotFoundException(`Lead with ID '${id}' was not found.`);
    }

    return {
      lead: mapCrmLeadToDto(lead),
    };
  }

  async create(user: AuthUser, dto: CreateLeadDto): Promise<LeadResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const leadNo = await this.generateNextLeadNumber(companyId);

    const lead = await this.prisma.crmLead.create({
      data: {
        companyId,
        branchUnitId: dto.branchUnitId ?? null,
        leadNo,
        companyName: dto.companyName.trim(),
        contactPerson: dto.contactPerson.trim(),
        position: dto.position?.trim() || null,
        email: dto.email?.trim() || null,
        contactNo: dto.contactNo?.trim() || null,
        address: dto.address?.trim() || null,
        status: dto.status ?? LeadStatus.NEW,
        source: dto.source ?? undefined,
        customSource: dto.customSource?.trim() || null,
        estimatedValue: dto.estimatedValue ?? 0,
        assignedToUserId: dto.assignedToUserId ?? null,
        assignedToName: dto.assignedToName?.trim() || null,
        notes: dto.notes?.trim() || null,
        createdByUserId: user.id,
      },
    });

    return {
      lead: mapCrmLeadToDto(lead),
    };
  }

  async bulkCreate(user: AuthUser, dto: BulkCreateLeadsDto): Promise<BulkCreateLeadsResponseDto> {
    const companyId = this.ensureCompanyId(user);
    if (!dto.leads || dto.leads.length === 0) {
      throw new BadRequestException('At least one lead is required for bulk creation.');
    }

    const currentYear = new Date().getFullYear();
    const prefix = `LD-${currentYear}-`;

    const latest = await this.prisma.crmLead.findFirst({
      where: {
        companyId,
        leadNo: { startsWith: prefix },
      },
      orderBy: { id: 'desc' },
      select: { leadNo: true },
    });

    let currentNum = 0;
    if (latest) {
      const suffix = latest.leadNo.replace(prefix, '');
      const parsed = parseInt(suffix, 10);
      currentNum = Number.isNaN(parsed) ? 0 : parsed;
    }

    const createdLeads = [];
    for (const leadDto of dto.leads) {
      currentNum += 1;
      const leadNo = `${prefix}${currentNum.toString().padStart(5, '0')}`;

      const lead = await this.prisma.crmLead.create({
        data: {
          companyId,
          branchUnitId: leadDto.branchUnitId ?? null,
          leadNo,
          companyName: leadDto.companyName.trim(),
          contactPerson: leadDto.contactPerson.trim(),
          position: leadDto.position?.trim() || null,
          email: leadDto.email?.trim() || null,
          contactNo: leadDto.contactNo?.trim() || null,
          address: leadDto.address?.trim() || null,
          status: leadDto.status ?? LeadStatus.NEW,
          source: leadDto.source ?? undefined,
          customSource: leadDto.customSource?.trim() || null,
          estimatedValue: leadDto.estimatedValue ?? 0,
          assignedToUserId: leadDto.assignedToUserId ?? null,
          assignedToName: leadDto.assignedToName?.trim() || null,
          notes: leadDto.notes?.trim() || null,
          createdByUserId: user.id,
        },
      });

      createdLeads.push(lead);
    }

    return {
      success: true,
      count: createdLeads.length,
      items: createdLeads.map(mapCrmLeadToDto),
    };
  }

  async update(user: AuthUser, id: string, dto: UpdateLeadDto): Promise<LeadResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const parsedId = this.parseBigIntId(id);

    const existing = await this.prisma.crmLead.findFirst({
      where: {
        id: parsedId,
        companyId,
        deletedAt: null,
      },
    });

    if (!existing) {
      throw new NotFoundException(`Lead with ID '${id}' was not found.`);
    }

    const updated = await this.prisma.crmLead.update({
      where: { id: parsedId },
      data: {
        companyName: dto.companyName !== undefined ? dto.companyName.trim() : undefined,
        contactPerson: dto.contactPerson !== undefined ? dto.contactPerson.trim() : undefined,
        position: dto.position !== undefined ? dto.position?.trim() || null : undefined,
        email: dto.email !== undefined ? dto.email?.trim() || null : undefined,
        contactNo: dto.contactNo !== undefined ? dto.contactNo?.trim() || null : undefined,
        address: dto.address !== undefined ? dto.address?.trim() || null : undefined,
        status: dto.status !== undefined ? dto.status : undefined,
        source: dto.source !== undefined ? dto.source : undefined,
        customSource: dto.customSource !== undefined ? dto.customSource?.trim() || null : undefined,
        estimatedValue: dto.estimatedValue !== undefined ? dto.estimatedValue : undefined,
        assignedToUserId: dto.assignedToUserId !== undefined ? dto.assignedToUserId : undefined,
        assignedToName: dto.assignedToName !== undefined ? dto.assignedToName?.trim() || null : undefined,
        qualificationNotes: dto.qualificationNotes !== undefined ? dto.qualificationNotes?.trim() || null : undefined,
        disqualificationReason: dto.disqualificationReason !== undefined ? dto.disqualificationReason?.trim() || null : undefined,
        notes: dto.notes !== undefined ? dto.notes?.trim() || null : undefined,
        updatedByUserId: user.id,
      },
    });

    return {
      lead: mapCrmLeadToDto(updated),
    };
  }

  async remove(user: AuthUser, id: string): Promise<{ success: boolean; message: string }> {
    const companyId = this.ensureCompanyId(user);
    const parsedId = this.parseBigIntId(id);

    const existing = await this.prisma.crmLead.findFirst({
      where: {
        id: parsedId,
        companyId,
        deletedAt: null,
      },
    });

    if (!existing) {
      throw new NotFoundException(`Lead with ID '${id}' was not found.`);
    }

    await this.prisma.crmLead.update({
      where: { id: parsedId },
      data: {
        deletedAt: new Date(),
        updatedByUserId: user.id,
      },
    });

    return {
      success: true,
      message: `Lead '${existing.leadNo}' has been archived.`,
    };
  }

  async convertLead(user: AuthUser, id: string, dto: ConvertLeadDto): Promise<ConvertLeadResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const parsedId = this.parseBigIntId(id);

    const lead = await this.prisma.crmLead.findFirst({
      where: {
        id: parsedId,
        companyId,
        deletedAt: null,
      },
    });

    if (!lead) {
      throw new NotFoundException(`Lead with ID '${id}' was not found.`);
    }

    if (lead.status === LeadStatus.CONVERTED) {
      throw new BadRequestException(`Lead '${lead.leadNo}' has already been converted.`);
    }

    const opportunityNo = await this.generateNextOpportunityNumber(companyId);
    const dealTitle = dto.opportunityTitle?.trim() || `${lead.companyName} - Deal`;
    const dealAmount = dto.amount !== undefined ? dto.amount : Number(lead.estimatedValue ?? 0);

    // Resolve pipeline stage
    let targetStageId: bigint | null = dto.stageId ? BigInt(dto.stageId) : null;
    let targetCustomStageName: string | null = dto.customStageName?.trim() || null;
    let targetProbability: number = dto.probability !== undefined ? dto.probability : 30;
    let targetStageEnum: OpportunityStage = dto.stage ?? OpportunityStage.QUALIFICATION;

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
      // Find matching stage by customStageName or stage enum or fallback to first stage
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
        branchUnitId: lead.branchUnitId,
        opportunityNo,
        title: dealTitle,
        description: lead.notes,
        stage: targetStageEnum,
        stageId: targetStageId,
        customStageName: targetCustomStageName,
        stageEnteredAt: new Date(),
        productName: dto.productName?.trim() || null,
        type: dto.type ?? OpportunityType.NEW_BUSINESS,
        amount: dealAmount,
        probability: targetProbability,
        expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : null,
        accountName: lead.companyName,
        contactPerson: lead.contactPerson,
        contactEmail: lead.email,
        contactPhone: lead.contactNo,
        leadId: lead.id,
        assignedToUserId: lead.assignedToUserId ?? user.id,
        assignedToName: lead.assignedToName ?? null,
        notes: dto.qualificationNotes ? `Qualification Notes: ${dto.qualificationNotes}` : null,
        createdByUserId: user.id,
        updatedByUserId: user.id,
      },
    });

    const updatedLead = await this.prisma.crmLead.update({
      where: { id: lead.id },
      data: {
        status: LeadStatus.CONVERTED,
        convertedAt: new Date(),
        convertedOpportunityId: opportunity.id,
        qualificationNotes: dto.qualificationNotes?.trim() || lead.qualificationNotes,
        updatedByUserId: user.id,
      },
    });

    return {
      lead: mapCrmLeadToDto(updatedLead),
      opportunity: mapCrmOpportunityToDto(opportunity),
    };
  }

  private parseBigIntId(id: string): bigint {
    try {
      return BigInt(id);
    } catch {
      throw new BadRequestException(`Invalid ID format: '${id}'`);
    }
  }

  private async generateNextLeadNumber(companyId: number): Promise<string> {
    const currentYear = new Date().getFullYear();
    const prefix = `LD-${currentYear}-`;

    const latest = await this.prisma.crmLead.findFirst({
      where: {
        companyId,
        leadNo: { startsWith: prefix },
      },
      orderBy: { id: 'desc' },
      select: { leadNo: true },
    });

    if (!latest) {
      return `${prefix}00001`;
    }

    const suffix = latest.leadNo.replace(prefix, '');
    const currentNum = parseInt(suffix, 10);
    const nextNum = Number.isNaN(currentNum) ? 1 : currentNum + 1;

    return `${prefix}${nextNum.toString().padStart(5, '0')}`;
  }

  private async generateNextOpportunityNumber(companyId: number): Promise<string> {
    const currentYear = new Date().getFullYear();
    const prefix = `OPP-${currentYear}-`;

    const latest = await this.prisma.crmOpportunity.findFirst({
      where: {
        companyId,
        opportunityNo: { startsWith: prefix },
      },
      orderBy: { id: 'desc' },
      select: { opportunityNo: true },
    });

    if (!latest) {
      return `${prefix}00001`;
    }

    const suffix = latest.opportunityNo.replace(prefix, '');
    const currentNum = parseInt(suffix, 10);
    const nextNum = Number.isNaN(currentNum) ? 1 : currentNum + 1;

    return `${prefix}${nextNum.toString().padStart(5, '0')}`;
  }
}
