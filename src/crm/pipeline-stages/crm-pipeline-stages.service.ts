import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { CrmPrismaService } from '../../prisma/crm-prisma.service';
import { CreatePipelineStageDto } from './dto/create-pipeline-stage.dto';
import {
  PipelineStageDto,
  PipelineStageListResponseDto,
  PipelineStageResponseDto,
} from './dto/pipeline-stage-response.dto';
import { ReorderPipelineStagesDto } from './dto/reorder-pipeline-stages.dto';
import { UpdatePipelineStageDto } from './dto/update-pipeline-stage.dto';
import type { CrmPipelineStage } from '#gr8neo/prisma/crm';

export const DefaultPipelineStages = [
  { name: 'Needs Analysis', code: 'needs-analysis', defaultProbability: 20, color: 'sky', sortOrder: 0, isWon: false, isLost: false },
  { name: 'Demo / Assessment', code: 'demo-assessment', defaultProbability: 40, color: 'teal', sortOrder: 1, isWon: false, isLost: false },
  { name: 'Scoping', code: 'scoping', defaultProbability: 50, color: 'blue', sortOrder: 2, isWon: false, isLost: false },
  { name: 'Quotation Sent', code: 'quotation-sent', defaultProbability: 70, color: 'purple', sortOrder: 3, isWon: false, isLost: false },
  { name: 'Negotiation', code: 'negotiation', defaultProbability: 80, color: 'amber', sortOrder: 4, isWon: false, isLost: false },
  { name: 'Closed Won', code: 'closed-won', defaultProbability: 100, color: 'emerald', sortOrder: 5, isWon: true, isLost: false },
  { name: 'Closed Lost', code: 'closed-lost', defaultProbability: 0, color: 'rose', sortOrder: 6, isWon: false, isLost: true },
];

@Injectable()
export class CrmPipelineStagesService {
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
      throw new BadRequestException('Invalid stage ID format.');
    }
  }

  private mapStageToDto(stage: CrmPipelineStage): PipelineStageDto {
    return {
      id: stage.id.toString(),
      companyId: stage.companyId,
      code: stage.code,
      name: stage.name,
      description: stage.description,
      defaultProbability: stage.defaultProbability,
      sortOrder: stage.sortOrder,
      color: stage.color,
      isWon: stage.isWon,
      isLost: stage.isLost,
      isActive: stage.isActive,
      createdAt: stage.createdAt.toISOString(),
      updatedAt: stage.updatedAt.toISOString(),
    };
  }

  async findAll(user: AuthUser): Promise<PipelineStageListResponseDto> {
    const companyId = this.ensureCompanyId(user);

    let stages = await this.prisma.crmPipelineStage.findMany({
      where: { companyId, isActive: true },
      orderBy: { sortOrder: 'asc' },
    });

    // Auto-seed default pipeline stages if this company hasn't configured any yet
    if (stages.length === 0) {
      for (const def of DefaultPipelineStages) {
        await this.prisma.crmPipelineStage.create({
          data: {
            companyId,
            name: def.name,
            code: def.code,
            defaultProbability: def.defaultProbability,
            color: def.color,
            sortOrder: def.sortOrder,
            isWon: def.isWon,
            isLost: def.isLost,
            isActive: true,
          },
        });
      }

      stages = await this.prisma.crmPipelineStage.findMany({
        where: { companyId, isActive: true },
        orderBy: { sortOrder: 'asc' },
      });
    }

    return {
      items: stages.map((s) => this.mapStageToDto(s)),
    };
  }

  async findById(user: AuthUser, id: string): Promise<PipelineStageResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const stageId = this.parseBigIntId(id);

    const stage = await this.prisma.crmPipelineStage.findFirst({
      where: { id: stageId, companyId, isActive: true },
    });

    if (!stage) {
      throw new NotFoundException(`Stage with ID ${id} not found.`);
    }

    return { item: this.mapStageToDto(stage) };
  }

  async create(user: AuthUser, dto: CreatePipelineStageDto): Promise<PipelineStageResponseDto> {
    const companyId = this.ensureCompanyId(user);

    const baseCode = (dto.code || dto.name)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const existingCount = await this.prisma.crmPipelineStage.count({
      where: { companyId },
    });

    const code = `${baseCode}-${Date.now().toString(36).slice(-4)}`;

    const stage = await this.prisma.crmPipelineStage.create({
      data: {
        companyId,
        code,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        defaultProbability: dto.defaultProbability ?? 10,
        sortOrder: dto.sortOrder ?? existingCount,
        color: dto.color?.trim() || 'sky',
        isWon: dto.isWon ?? false,
        isLost: dto.isLost ?? false,
        isActive: true,
      },
    });

    return { item: this.mapStageToDto(stage) };
  }

  async update(user: AuthUser, id: string, dto: UpdatePipelineStageDto): Promise<PipelineStageResponseDto> {
    const companyId = this.ensureCompanyId(user);
    const stageId = this.parseBigIntId(id);

    const existing = await this.prisma.crmPipelineStage.findFirst({
      where: { id: stageId, companyId },
    });

    if (!existing) {
      throw new NotFoundException(`Stage with ID ${id} not found.`);
    }

    const updated = await this.prisma.crmPipelineStage.update({
      where: { id: stageId },
      data: {
        name: dto.name?.trim() || undefined,
        description: dto.description !== undefined ? dto.description?.trim() || null : undefined,
        defaultProbability: dto.defaultProbability !== undefined ? dto.defaultProbability : undefined,
        sortOrder: dto.sortOrder !== undefined ? dto.sortOrder : undefined,
        color: dto.color !== undefined ? dto.color?.trim() || null : undefined,
        isWon: dto.isWon !== undefined ? dto.isWon : undefined,
        isLost: dto.isLost !== undefined ? dto.isLost : undefined,
        isActive: dto.isActive !== undefined ? dto.isActive : undefined,
      },
    });

    return { item: this.mapStageToDto(updated) };
  }

  async remove(user: AuthUser, id: string): Promise<{ success: boolean }> {
    const companyId = this.ensureCompanyId(user);
    const stageId = this.parseBigIntId(id);

    const existing = await this.prisma.crmPipelineStage.findFirst({
      where: { id: stageId, companyId },
    });

    if (!existing) {
      throw new NotFoundException(`Stage with ID ${id} not found.`);
    }

    await this.prisma.crmPipelineStage.update({
      where: { id: stageId },
      data: { isActive: false },
    });

    return { success: true };
  }

  async reorder(user: AuthUser, dto: ReorderPipelineStagesDto): Promise<{ success: boolean }> {
    const companyId = this.ensureCompanyId(user);

    for (const [index, stageIdStr] of dto.stageIds.entries()) {
      const stageId = this.parseBigIntId(stageIdStr);
      await this.prisma.crmPipelineStage.updateMany({
        where: { id: stageId, companyId },
        data: { sortOrder: index },
      });
    }

    return { success: true };
  }
}
