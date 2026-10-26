import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { SystemDefaultOcrModuleConfigs } from './defaults/ocr-maintenance.defaults';
import type { OcrModuleConfigContainerResponseDto, OcrModuleConfigListResponseDto, OcrModuleConfigResponseDto } from './dto/ocr-module-config-response.dto';
import type { SaveOcrModuleConfigDto } from './dto/save-ocr-module-config.dto';
import type { UpdateOcrStatusDto } from './dto/update-ocr-status.dto';
import { toPrismaOcrFieldRules } from './ocr-field-rules.prisma';
import { mapOcrModuleConfig } from './mappers/ocr-maintenance.mapper';

@Injectable()
export class OcrMaintenanceService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  private async authorizeRead(user: AuthUser): Promise<number> {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return companyId;
  }

  private async authorizeWrite(user: AuthUser): Promise<number> {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    await this.core.assertCompanyAdminAccess(user, companyId, 'You do not have permission to manage OCR configurations.');
    return companyId;
  }

  private validateOcrRuleConstraints(dto: SaveOcrModuleConfigDto): void {
    if (dto.ocrEnabled) {
      const hasActiveField = dto.fieldRules.some((rule) => rule.extractionEnabled);
      if (!hasActiveField) {
        throw new BadRequestException('At least one field must be enabled for extraction when OCR is enabled.');
      }
    }
  }

  async findAll(user: AuthUser): Promise<OcrModuleConfigListResponseDto> {
    const companyId = await this.authorizeRead(user);

    let records = await this.prisma.ocrModuleConfig.findMany({
      where: { companyId },
      orderBy: { createdAt: 'asc' },
    });

    // Lazy initialization: if company has no persisted records yet, seed system defaults
    if (records.length === 0) {
      records = await this.seedDefaultConfigsForCompany(companyId, user.id);
    }

    return {
      records: records.map((record) => mapOcrModuleConfig(record)),
    };
  }

  async findOne(user: AuthUser, id: string): Promise<OcrModuleConfigContainerResponseDto> {
    const companyId = await this.authorizeRead(user);
    const record = await this.findCompanyRecord(companyId, id);

    return {
      record: mapOcrModuleConfig(record),
    };
  }

  async findConfigByModuleCode(companyId: number, moduleCode: string): Promise<OcrModuleConfigResponseDto> {
    const normalizedCode = moduleCode.trim().toUpperCase();
    let record = await this.prisma.ocrModuleConfig.findFirst({
      where: {
        companyId,
        moduleCode: normalizedCode,
      },
    });

    if (!record) {
      const existingCount = await this.prisma.ocrModuleConfig.count({
        where: { companyId },
      });
      if (existingCount === 0) {
        await this.seedDefaultConfigsForCompany(companyId);
        record = await this.prisma.ocrModuleConfig.findFirst({
          where: {
            companyId,
            moduleCode: normalizedCode,
          },
        });
      } else {
        const defaultCfg = SystemDefaultOcrModuleConfigs.find((c) => c.moduleCode === normalizedCode);
        if (defaultCfg) {
          record = await this.prisma.ocrModuleConfig.create({
            data: {
              id: randomUUID(),
              companyId,
              moduleCode: defaultCfg.moduleCode,
              moduleName: defaultCfg.moduleName,
              documentType: defaultCfg.documentType,
              category: defaultCfg.category,
              ocrEnabled: defaultCfg.ocrEnabled,
              reviewPolicy: defaultCfg.reviewPolicy,
              defaultConfidenceThreshold: defaultCfg.defaultConfidenceThreshold,
              extractLineItems: defaultCfg.extractLineItems,
              status: defaultCfg.status,
              fieldRules: toPrismaOcrFieldRules(defaultCfg.fieldRules),
            },
          });
        }
      }
    }

    if (!record) {
      throw new NotFoundException(`OCR configuration for module '${moduleCode}' not found for company ${companyId}.`);
    }

    return mapOcrModuleConfig(record);
  }

  async create(user: AuthUser, dto: SaveOcrModuleConfigDto): Promise<OcrModuleConfigContainerResponseDto> {
    const companyId = await this.authorizeWrite(user);
    this.validateOcrRuleConstraints(dto);

    try {
      const created = await this.prisma.ocrModuleConfig.create({
        data: {
          id: randomUUID(),
          companyId,
          moduleCode: dto.moduleCode.trim().toUpperCase(),
          moduleName: dto.moduleName.trim(),
          documentType: dto.documentType.trim(),
          category: dto.category,
          ocrEnabled: dto.ocrEnabled,
          reviewPolicy: dto.reviewPolicy,
          defaultConfidenceThreshold: dto.defaultConfidenceThreshold,
          extractLineItems: dto.extractLineItems,
          status: dto.status,
          fieldRules: toPrismaOcrFieldRules(dto.fieldRules),
          createdByUserId: user.id,
          updatedByUserId: user.id,
        },
      });

      return {
        record: mapOcrModuleConfig(created),
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, `OCR configuration for module '${dto.moduleName}' already exists for this company.`);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: SaveOcrModuleConfigDto): Promise<OcrModuleConfigContainerResponseDto> {
    const companyId = await this.authorizeWrite(user);
    await this.findCompanyRecord(companyId, id);
    this.validateOcrRuleConstraints(dto);

    try {
      const updated = await this.prisma.ocrModuleConfig.update({
        where: { id },
        data: {
          moduleCode: dto.moduleCode.trim().toUpperCase(),
          moduleName: dto.moduleName.trim(),
          documentType: dto.documentType.trim(),
          category: dto.category,
          ocrEnabled: dto.ocrEnabled,
          reviewPolicy: dto.reviewPolicy,
          defaultConfidenceThreshold: dto.defaultConfidenceThreshold,
          extractLineItems: dto.extractLineItems,
          status: dto.status,
          fieldRules: toPrismaOcrFieldRules(dto.fieldRules),
          updatedByUserId: user.id,
        },
      });

      return {
        record: mapOcrModuleConfig(updated),
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, `OCR configuration for module '${dto.moduleName}' already exists for this company.`);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateOcrStatusDto): Promise<OcrModuleConfigContainerResponseDto> {
    const companyId = await this.authorizeWrite(user);
    await this.findCompanyRecord(companyId, id);

    const updated = await this.prisma.ocrModuleConfig.update({
      where: { id },
      data: {
        status: dto.status,
        updatedByUserId: user.id,
      },
    });

    return {
      record: mapOcrModuleConfig(updated),
    };
  }

  async delete(user: AuthUser, id: string): Promise<{ success: boolean; message: string }> {
    const companyId = await this.authorizeWrite(user);
    const existing = await this.findCompanyRecord(companyId, id);

    await this.prisma.ocrModuleConfig.delete({
      where: { id: existing.id },
    });

    return {
      success: true,
      message: `OCR configuration for '${existing.moduleName}' removed.`,
    };
  }

  async resetToDefaults(user: AuthUser): Promise<OcrModuleConfigListResponseDto> {
    const companyId = await this.authorizeWrite(user);

    await this.prisma.ocrModuleConfig.deleteMany({
      where: { companyId },
    });

    const seeded = await this.seedDefaultConfigsForCompany(companyId, user.id);

    return {
      records: seeded.map((record) => mapOcrModuleConfig(record)),
    };
  }

  private async findCompanyRecord(companyId: number, id: string) {
    const record = await this.prisma.ocrModuleConfig.findFirst({
      where: { id, companyId },
    });

    if (!record) {
      throw new NotFoundException('OCR configuration record not found.');
    }

    return record;
  }

  private async seedDefaultConfigsForCompany(companyId: number, userId?: number | null) {
    const seeds = SystemDefaultOcrModuleConfigs.map((cfg) => ({
      id: randomUUID(),
      companyId,
      moduleCode: cfg.moduleCode,
      moduleName: cfg.moduleName,
      documentType: cfg.documentType,
      category: cfg.category,
      ocrEnabled: cfg.ocrEnabled,
      reviewPolicy: cfg.reviewPolicy,
      defaultConfidenceThreshold: cfg.defaultConfidenceThreshold,
      extractLineItems: cfg.extractLineItems,
      status: cfg.status,
      fieldRules: toPrismaOcrFieldRules(cfg.fieldRules),
      createdByUserId: userId ?? null,
      updatedByUserId: userId ?? null,
    }));

    await this.prisma.ocrModuleConfig.createMany({
      data: seeds,
    });

    return this.prisma.ocrModuleConfig.findMany({
      where: { companyId },
      orderBy: { createdAt: 'asc' },
    });
  }
}
