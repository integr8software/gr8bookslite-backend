import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ProjectMaintenanceStatus, type ProjectTemplate } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../../common/utils/prisma-error.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import type { CreateProjectTemplateDto } from './dto/create-project-template.dto';
import type { UpdateProjectTemplateDto } from './dto/update-project-template.dto';
import { mapProjectTemplate } from './project-template.mapper';

const ProjectMaintenanceModuleCode = 'PJM';
const ProjectTemplatePermissionMessage = 'You do not have permission to manage project templates.';
const DuplicateTemplateNameMessage = 'A project template with this name already exists.';

@Injectable()
export class ProjectTemplatesService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findAll(user: AuthUser) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const templates = await this.prisma.projectTemplate.findMany({
      where: { companyId },
      orderBy: [{ templateName: 'asc' }, { id: 'asc' }],
    });

    return {
      templates: await this.mapWithAuditUsers(templates),
      permissions: getModulePermissions(user, companyId, ProjectMaintenanceModuleCode, { includeImport: true }),
    };
  }

  async create(user: AuthUser, dto: CreateProjectTemplateDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    const templateName = await this.ensureNameAvailable(companyId, dto.templateName);

    try {
      const template = await this.prisma.projectTemplate.create({
        data: {
          companyId,
          ...this.toDefaultsData(dto),
          templateName,
          status: dto.status ?? ProjectMaintenanceStatus.ACTIVE,
          createdByUserId: user.id,
        },
      });

      return { message: 'Project template created successfully.', template: (await this.mapWithAuditUsers([template]))[0] };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, DuplicateTemplateNameMessage);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateProjectTemplateDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const templateId = parsePositiveBigIntId(id);
    await this.ensureTemplateExists(companyId, templateId);
    const templateName = dto.templateName === undefined ? undefined : await this.ensureNameAvailable(companyId, dto.templateName, templateId);

    try {
      const template = await this.prisma.projectTemplate.update({
        where: { id: templateId, companyId },
        data: {
          ...this.toDefaultsData(dto),
          ...(templateName !== undefined ? { templateName } : {}),
          ...(dto.status ? { status: dto.status } : {}),
          updatedByUserId: user.id,
        },
      });

      return { message: 'Project template updated successfully.', template: (await this.mapWithAuditUsers([template]))[0] };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, DuplicateTemplateNameMessage);
      throw error;
    }
  }

  async remove(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const { count } = await this.prisma.projectTemplate.deleteMany({ where: { id: parsePositiveBigIntId(id), companyId } });

    if (!count) {
      throw new NotFoundException('Project template not found.');
    }

    return { message: 'Project template deleted successfully.' };
  }

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, ProjectMaintenanceModuleCode, action, ProjectTemplatePermissionMessage);
    return companyId;
  }

  /** Undefined leaves a default unchanged; null or blank clears it. */
  private toDefaultsData(dto: UpdateProjectTemplateDto) {
    return {
      ...(dto.projectName !== undefined ? { projectName: dto.projectName?.trim() || null } : {}),
      ...(dto.projectBudget !== undefined ? { projectBudget: dto.projectBudget } : {}),
      ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
      ...(dto.description !== undefined ? { projectDescription: dto.description?.trim() || null } : {}),
    };
  }

  private async ensureTemplateExists(companyId: number, id: bigint) {
    const template = await this.prisma.projectTemplate.findFirst({ where: { id, companyId }, select: { id: true } });

    if (!template) {
      throw new NotFoundException('Project template not found.');
    }
  }

  private async ensureNameAvailable(companyId: number, name: string | null, excludedId?: bigint) {
    const templateName = name?.trim();

    if (!templateName) {
      throw new BadRequestException('Template name is required.');
    }

    const existing = await this.prisma.projectTemplate.findFirst({
      where: {
        companyId,
        ...(excludedId ? { id: { not: excludedId } } : {}),
        templateName: { equals: templateName, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException(DuplicateTemplateNameMessage);
    }

    return templateName;
  }

  private async mapWithAuditUsers(templates: ProjectTemplate[]) {
    const userNames = await this.core.auditUserNames(templates.flatMap((template) => [template.createdByUserId, template.updatedByUserId]));
    return templates.map((template) => mapProjectTemplate(template, userNames));
  }
}
