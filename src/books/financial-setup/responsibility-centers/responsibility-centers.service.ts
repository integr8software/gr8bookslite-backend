import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ResponsibilityCenterCategory, ResponsibilityCenterStatus } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreateResponsibilityCenterDto } from './dto/create-responsibility-center.dto';
import { RecordResponsibilityCenterUploadDto } from './dto/record-responsibility-center-upload.dto';
import { GetResponsibilityCenterListQueryDto } from './dto/get-responsibility-center-list-query.dto';
import { UpdateResponsibilityCenterStatusDto } from './dto/update-responsibility-center-status.dto';
import { UpdateResponsibilityCenterDto } from './dto/update-responsibility-center.dto';
import { mapResponsibilityCenter } from './mappers/responsibility-center.mapper';
import { ResponsibilityCenterInclude } from './prisma/responsibility-center.include';
import type { ResponsibilityCenterWithRelations } from './types/responsibility-center-with-relations.type';
import {
  getClassificationDefaultByFinancialType,
  getFinancialTypeByClassificationCode,
  ResponsibilityCenterTypeNameByCategory,
} from './utils/responsibility-center-defaults.util';

import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
const ResponsibilityCenterPermissionModuleCode = 'RC';
const ResponsibilityCenterUploadEntityType = 'ResponsibilityCenterUpload';

@Injectable()
export class ResponsibilityCentersService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findClassifications(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to manage responsibility centers.',
    );

    const classifications = await this.prisma.responsibilityCenterClassification.findMany({
      where: { status: ResponsibilityCenterStatus.ACTIVE },
      orderBy: { id: 'asc' },
    });

    return {
      classifications: classifications.map((classification) => ({
        id: classification.id.toString(),
        code: classification.code,
        name: classification.name,
        trackingBehavior: classification.trackingBehavior,
        isSystem: classification.isSystem,
        status: classification.status,
      })),
    };
  }

  async findTypes(user: AuthUser, classificationId?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to manage responsibility centers.',
    );

    const parsedClassificationId = classificationId ? parsePositiveBigIntId(classificationId, 'classificationId') : undefined;
    const types = await this.prisma.responsibilityCenterType.findMany({
      where: {
        status: ResponsibilityCenterStatus.ACTIVE,
        ...(parsedClassificationId ? { classificationId: parsedClassificationId } : {}),
        classification: { status: ResponsibilityCenterStatus.ACTIVE },
      },
      include: { classification: true },
      orderBy: [{ classificationId: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    });

    return {
      types: types.map((type) => this.mapResponsibilityCenterType(type)),
    };
  }

  async suggestCode(user: AuthUser, typeId: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.CREATE,
      'You do not have permission to manage responsibility centers.',
    );

    const type = await this.findActiveTypeOrThrow(parsePositiveBigIntId(typeId, 'typeId'));

    const code = await this.prisma.$transaction((tx) => this.generateNextCode(tx, companyId, type));

    return { code };
  }

  async findAll(user: AuthUser, query: GetResponsibilityCenterListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to manage responsibility centers.',
    );

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = this.buildListWhere(companyId, query);
    const orderBy = this.buildOrderBy(query);

    const [centers, total, statistics] = await Promise.all([
      this.prisma.responsibilityCenter.findMany({
        where,
        include: ResponsibilityCenterInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.responsibilityCenter.count({ where }),
      this.getStatistics(companyId),
    ]);

    return {
      centers: await this.mapCentersWithAuditUsers(centers),
      statistics,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      permissions: getModulePermissions(user, companyId, ResponsibilityCenterPermissionModuleCode),
    };
  }

  async findOptions(user: AuthUser, query: GetResponsibilityCenterListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const search = query.search?.trim();

    const responsibilityCenters = await this.prisma.responsibilityCenter.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: ResponsibilityCenterStatus.ACTIVE,
        ...(query.typeId ? { typeId: parsePositiveBigIntId(query.typeId, 'typeId') } : {}),
        ...(query.classificationId
          ? {
              type: {
                classificationId: parsePositiveBigIntId(query.classificationId, 'classificationId'),
              },
            }
          : {}),
        ...(search
          ? {
              OR: [{ code: { contains: search, mode: 'insensitive' } }, { name: { contains: search, mode: 'insensitive' } }],
            }
          : {}),
      },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        type: {
          select: {
            name: true,
          },
        },
      },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });

    return {
      responsibilityCenters: responsibilityCenters.map((center) => ({
        id: center.id.toString(),
        code: center.code,
        name: center.name,
        typeName: center.type.name,
        status: center.status,
      })),
    };
  }

  async findTree(user: AuthUser, query: GetResponsibilityCenterListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to manage responsibility centers.',
    );

    const centers = await this.prisma.responsibilityCenter.findMany({
      where: this.buildListWhere(companyId, query),
      include: ResponsibilityCenterInclude,
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
    const mappedCenters = await this.mapCentersWithAuditUsers(centers);

    return {
      centers: this.buildTree(mappedCenters),
      statistics: await this.getStatistics(companyId),
      permissions: getModulePermissions(user, companyId, ResponsibilityCenterPermissionModuleCode),
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to manage responsibility centers.',
    );

    const center = await this.findCenterOrThrow(companyId, parsePositiveBigIntId(id));

    return {
      center: (await this.mapCentersWithAuditUsers([center]))[0],
      permissions: getModulePermissions(user, companyId, ResponsibilityCenterPermissionModuleCode),
    };
  }

  async getUploadHistory(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.VIEW,
      'You do not have permission to manage responsibility centers.',
    );

    const logs = await this.core.findManyAuditLogs({
      where: { companyId, entityType: ResponsibilityCenterUploadEntityType },
      include: { actorUser: { select: { name: true, email: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });

    return {
      uploads: logs.map((log) => {
        const metadata = log.metadata && typeof log.metadata === 'object' && !Array.isArray(log.metadata) ? log.metadata : {};
        const centers = Array.isArray(metadata.centers) ? metadata.centers : [];
        return {
          id: log.id.toString(),
          fileName: typeof metadata.fileName === 'string' ? metadata.fileName : 'Unknown source',
          mode: typeof metadata.mode === 'string' ? metadata.mode : 'all-rows',
          attemptedCount: typeof metadata.attemptedCount === 'number' ? metadata.attemptedCount : 0,
          importedCount: centers.length,
          centers: centers.filter((center): center is { id: string; code: string; name: string } =>
            Boolean(
              center &&
              typeof center === 'object' &&
              !Array.isArray(center) &&
              typeof center.id === 'string' &&
              typeof center.code === 'string' &&
              typeof center.name === 'string',
            ),
          ),
          failureReason: typeof metadata.failureReason === 'string' ? metadata.failureReason : null,
          actorName:
            (typeof metadata.actorName === 'string' && metadata.actorName.trim()) || log.actorUser?.name?.trim() || log.actorUser?.email || 'Unknown user',
          actorEmail: (typeof metadata.actorEmail === 'string' && metadata.actorEmail.trim()) || log.actorUser?.email || null,
          createdAt: log.createdAt.toISOString(),
        };
      }),
    };
  }

  async recordUpload(user: AuthUser, dto: RecordResponsibilityCenterUploadDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.CREATE,
      'You do not have permission to manage responsibility centers.',
    );

    const ids = dto.centerIds.map((id) => parsePositiveBigIntId(id, 'centerIds'));
    if (new Set(ids.map(String)).size !== ids.length || ids.length > dto.attemptedCount) {
      throw new BadRequestException('Upload counts or center IDs are invalid.');
    }
    const centers = ids.length
      ? await this.prisma.responsibilityCenter.findMany({
          where: { id: { in: ids }, companyId, createdByUserId: user.id, deletedAt: null },
          select: { id: true, code: true, name: true },
        })
      : [];
    if (centers.length !== ids.length) {
      throw new BadRequestException('Upload includes centers outside the current user or company.');
    }

    const [uploader] = await this.core.users([user.id]);

    const log = await this.core.createAuditLog({
      data: {
        companyId,
        actorUserId: user.id,
        action: dto.failureReason ? (centers.length ? 'UPLOAD_PARTIAL' : 'UPLOAD_FAILED') : 'UPLOAD',
        entityType: ResponsibilityCenterUploadEntityType,
        metadata: {
          module: 'Responsibility Center',
          actorName: uploader?.name?.trim() || uploader?.email || null,
          actorEmail: uploader?.email || null,
          description: `${centers.length} of ${dto.attemptedCount} responsibility centers imported.`,
          fileName: dto.fileName.trim() || 'Manual entry or paste',
          mode: dto.mode,
          attemptedCount: dto.attemptedCount,
          centers: centers.map((center) => ({ id: center.id.toString(), code: center.code, name: center.name })),
          failureReason: dto.failureReason?.trim() || null,
        },
      },
    });
    return { id: log.id.toString() };
  }

  async create(user: AuthUser, dto: CreateResponsibilityCenterDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.CREATE,
      'You do not have permission to manage responsibility centers.',
    );
    this.ensureRequiredText(dto.name, 'Name');
    await this.ensureNameAvailable(companyId, dto.name);
    const type = await this.resolveTypeForWrite(dto, true);
    const parentId = dto.parentId ? await this.resolveParentId(companyId, dto.parentId) : null;

    try {
      const center = await this.prisma.$transaction(async (tx) => {
        if (!dto.code?.trim()) {
          // Row lock on the type serializes auto codes for its prefix until commit (no raw SQL locks).
          await tx.responsibilityCenterType.update({ where: { id: type.id }, data: { updatedAt: new Date() } });
        }
        const code = dto.code?.trim() ? dto.code.trim().toUpperCase() : await this.generateNextCode(tx, companyId, type);

        await this.ensureCodeAvailable(companyId, code, undefined, tx);

        return tx.responsibilityCenter.create({
          data: {
            companyId,
            typeId: type.id,
            code,
            name: dto.name.trim(),
            category: this.categoryFromTypeName(type.name),
            financialType: this.financialTypeFromClassificationCode(type.classification.code),
            manager: dto.manager?.trim() || null,
            parentId,
            status: dto.status ?? ResponsibilityCenterStatus.ACTIVE,
            description: dto.description?.trim() || '',
            createdByUserId: user.id,
          },
          include: ResponsibilityCenterInclude,
        });
      });

      return {
        message: 'Responsibility center created successfully.',
        center: (await this.mapCentersWithAuditUsers([center]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A responsibility center with this code or name already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateResponsibilityCenterDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.UPDATE,
      'You do not have permission to manage responsibility centers.',
    );

    const centerId = parsePositiveBigIntId(id);
    const existingCenter = await this.findCenterOrThrow(companyId, centerId);
    const type = dto.typeId || dto.category || dto.financialType || dto.classificationId ? await this.resolveTypeForWrite(dto, true) : existingCenter.type;

    if (dto.code !== undefined) {
      this.ensureRequiredText(dto.code, 'Code');
      await this.ensureCodeAvailable(companyId, dto.code, centerId);
    }

    if (dto.name !== undefined) {
      this.ensureRequiredText(dto.name, 'Name');
      await this.ensureNameAvailable(companyId, dto.name, centerId);
    }

    // A move may target an inactive parent; the center then becomes inactive too (decision 2026-12-10).
    const parent = dto.parentId ? await this.findParentOrThrow(companyId, dto.parentId) : null;
    const parentId = dto.parentId === undefined ? undefined : (parent?.id ?? null);

    if (parentId !== undefined) {
      if (parentId === centerId) {
        throw new BadRequestException('A responsibility center cannot be its own parent.');
      }

      await this.ensureNoHierarchyCycle(companyId, centerId, parentId);
    }

    const movedUnderInactiveParent = parent !== null && parent.id !== existingCenter.parentId && parent.status !== ResponsibilityCenterStatus.ACTIVE;
    const nextStatus = movedUnderInactiveParent ? ResponsibilityCenterStatus.INACTIVE : dto.status;
    const statusChanged = nextStatus !== undefined && nextStatus !== existingCenter.status;

    try {
      const center = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.responsibilityCenter.update({
          where: { id: centerId },
          data: {
            ...(dto.code !== undefined ? { code: dto.code.trim().toUpperCase() } : {}),
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(type.id !== existingCenter.typeId
              ? {
                  typeId: type.id,
                  category: this.categoryFromTypeName(type.name),
                  financialType: this.financialTypeFromClassificationCode(type.classification.code),
                }
              : {}),
            ...(dto.manager !== undefined ? { manager: dto.manager.trim() || null } : {}),
            ...(parentId !== undefined ? { parentId } : {}),
            ...(dto.description !== undefined ? { description: dto.description.trim() || '' } : {}),
            updatedByUserId: user.id,
          },
          include: ResponsibilityCenterInclude,
        });

        if (!statusChanged || nextStatus === undefined) return updated;

        // Same cascade as PATCH /:id/status, so a child never stays active under an inactive parent.
        await this.applyStatusCascade(tx, companyId, centerId, updated.parentId, nextStatus, user.id);
        return tx.responsibilityCenter.findFirstOrThrow({ where: { id: centerId, companyId }, include: ResponsibilityCenterInclude });
      });

      return {
        message:
          movedUnderInactiveParent && statusChanged
            ? 'Responsibility center moved and set to inactive because its parent is inactive.'
            : 'Responsibility center updated successfully.',
        center: (await this.mapCentersWithAuditUsers([center]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A responsibility center with this code or name already exists.');
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateResponsibilityCenterStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      ResponsibilityCenterPermissionModuleCode,
      PermissionAction.UPDATE,
      'You do not have permission to manage responsibility centers.',
    );

    const centerId = parsePositiveBigIntId(id);
    const existingCenter = await this.findCenterOrThrow(companyId, centerId);

    const center = await this.prisma.$transaction(async (tx) => {
      await this.applyStatusCascade(tx, companyId, centerId, existingCenter.parentId, dto.status, user.id);

      return tx.responsibilityCenter.findFirstOrThrow({
        where: { id: centerId, companyId, deletedAt: null },
        include: ResponsibilityCenterInclude,
      });
    });

    return {
      message: 'Responsibility center status updated successfully.',
      center: (await this.mapCentersWithAuditUsers([center]))[0],
    };
  }

  private buildListWhere(companyId: number, query: GetResponsibilityCenterListQueryDto): Prisma.ResponsibilityCenterWhereInput {
    const search = query.search?.trim();

    return {
      companyId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.financialType ? { financialType: query.financialType } : {}),
      ...(query.typeId ? { typeId: parsePositiveBigIntId(query.typeId, 'typeId') } : {}),
      ...(query.classificationId
        ? {
            type: {
              classificationId: parsePositiveBigIntId(query.classificationId, 'classificationId'),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { code: { contains: search, mode: 'insensitive' } },
              { name: { contains: search, mode: 'insensitive' } },
              { manager: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
              { parent: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
  }

  private buildOrderBy(query: GetResponsibilityCenterListQueryDto): Prisma.ResponsibilityCenterOrderByWithRelationInput[] {
    const sortBy = query.sortBy ?? 'code';
    const sortDirection = query.sortDirection ?? 'asc';

    return [{ [sortBy]: sortDirection }, { id: 'asc' }];
  }

  private getStatistics(companyId: number) {
    return this.prisma.responsibilityCenter
      .groupBy({
        by: ['status', 'category'],
        where: { companyId, deletedAt: null },
        _count: { _all: true },
      })
      .then((groups) => {
        const statistics = {
          totalCenters: 0,
          activeCenters: 0,
          inactiveCenters: 0,
          departmentCenters: 0,
          branchCenters: 0,
          projectCenters: 0,
        };

        for (const group of groups) {
          const count = group._count._all;

          statistics.totalCenters += count;
          if (group.status === ResponsibilityCenterStatus.ACTIVE) statistics.activeCenters += count;
          if (group.status === ResponsibilityCenterStatus.INACTIVE) statistics.inactiveCenters += count;
          if (group.category === 'DEPARTMENT') statistics.departmentCenters += count;
          if (group.category === 'BRANCH') statistics.branchCenters += count;
          if (group.category === 'PROJECT') statistics.projectCenters += count;
        }

        return statistics;
      });
  }

  private async mapCentersWithAuditUsers(centers: ResponsibilityCenterWithRelations[]) {
    const userNames = await this.core.auditUserNames(centers.flatMap((center) => [center.createdByUserId, center.updatedByUserId]));

    return centers.map((center) => mapResponsibilityCenter(center, userNames));
  }

  private buildTree<TCenter extends { id: string; parentId: string | null }>(centers: TCenter[]) {
    const nodeById = new Map<string, TCenter & { children: TCenter[] }>();

    centers.forEach((center) => {
      nodeById.set(center.id, { ...center, children: [] });
    });

    const roots: Array<TCenter & { children: TCenter[] }> = [];

    nodeById.forEach((node) => {
      const parent = node.parentId ? nodeById.get(node.parentId) : undefined;

      if (parent) {
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    });

    return roots;
  }

  private async findCenterOrThrow(companyId: number, centerId: bigint) {
    const center = await this.prisma.responsibilityCenter.findFirst({
      where: { id: centerId, companyId, deletedAt: null },
      include: ResponsibilityCenterInclude,
    });

    if (!center) {
      throw new NotFoundException('Responsibility center not found.');
    }

    return center;
  }

  // Create needs an active parent; only a move (update) may target an inactive one.
  private async resolveParentId(companyId: number, parentId: string) {
    const parent = await this.findParentOrThrow(companyId, parentId);

    if (parent.status !== ResponsibilityCenterStatus.ACTIVE) {
      throw new BadRequestException('Parent responsibility center is inactive.');
    }

    return parent.id;
  }

  private findParentOrThrow(companyId: number, parentId: string) {
    return this.findCenterOrThrow(companyId, parsePositiveBigIntId(parentId, 'parentId'));
  }

  private async ensureNoHierarchyCycle(companyId: number, centerId: bigint, parentId: bigint | null) {
    let nextParentId = parentId;
    const visitedIds = new Set<string>();

    while (nextParentId) {
      if (nextParentId === centerId || visitedIds.has(nextParentId.toString())) {
        throw new BadRequestException('Parent center creates a circular hierarchy.');
      }

      visitedIds.add(nextParentId.toString());
      const parent = await this.prisma.responsibilityCenter.findFirst({
        where: { id: nextParentId, companyId, deletedAt: null },
        select: { parentId: true },
      });

      nextParentId = parent?.parentId ?? null;
    }
  }

  private async ensureCodeAvailable(
    companyId: number,
    code: string,
    excludedCenterId?: bigint,
    client: Pick<Prisma.TransactionClient, 'responsibilityCenter'> = this.prisma,
  ) {
    const normalizedCode = code.trim().toUpperCase();
    const existingCenter = await client.responsibilityCenter.findFirst({
      where: {
        companyId,
        deletedAt: null,
        id: excludedCenterId ? { not: excludedCenterId } : undefined,
        code: { equals: normalizedCode, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (existingCenter) {
      throw new ConflictException('A responsibility center with this code already exists.');
    }
  }

  private async ensureNameAvailable(companyId: number, name: string, excludedCenterId?: bigint) {
    const normalizedName = name.trim();
    const existingCenter = await this.prisma.responsibilityCenter.findFirst({
      where: {
        companyId,
        deletedAt: null,
        id: excludedCenterId ? { not: excludedCenterId } : undefined,
        name: { equals: normalizedName, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (existingCenter) {
      throw new ConflictException('A responsibility center with this name already exists.');
    }
  }

  private ensureRequiredText(value: string, label: string) {
    if (!value.trim()) {
      throw new BadRequestException(`${label} is required.`);
    }
  }

  private async resolveTypeForWrite(
    dto: Pick<CreateResponsibilityCenterDto, 'typeId' | 'classificationId' | 'category' | 'financialType'>,
    requireActive: boolean,
  ) {
    if (dto.typeId) {
      const type = await this.findTypeOrThrow(parsePositiveBigIntId(dto.typeId, 'typeId'), requireActive);
      this.ensureTypeMatchesClassification(type, dto.classificationId);
      return type;
    }

    if (!dto.category || !dto.financialType) {
      throw new BadRequestException('Classification and type are required.');
    }

    const classificationDefault = getClassificationDefaultByFinancialType(dto.financialType);

    if (!classificationDefault) {
      throw new BadRequestException('Invalid responsibility center classification.');
    }

    const typeName = ResponsibilityCenterTypeNameByCategory[dto.category];
    const type = await this.prisma.responsibilityCenterType.findFirst({
      where: {
        name: typeName,
        ...(requireActive ? { status: ResponsibilityCenterStatus.ACTIVE } : {}),
        classification: {
          code: classificationDefault.code,
          ...(requireActive ? { status: ResponsibilityCenterStatus.ACTIVE } : {}),
        },
      },
      include: { classification: true },
    });

    if (!type) {
      throw new BadRequestException('Selected responsibility center type is not available.');
    }

    return type;
  }

  private async findActiveTypeOrThrow(typeId: bigint) {
    return this.findTypeOrThrow(typeId, true);
  }

  private async findTypeOrThrow(typeId: bigint, requireActive: boolean) {
    const type = await this.prisma.responsibilityCenterType.findFirst({
      where: {
        id: typeId,
        ...(requireActive ? { status: ResponsibilityCenterStatus.ACTIVE } : {}),
        classification: {
          ...(requireActive ? { status: ResponsibilityCenterStatus.ACTIVE } : {}),
        },
      },
      include: { classification: true },
    });

    if (!type) {
      throw new BadRequestException('Selected responsibility center type is not available.');
    }

    return type;
  }

  private ensureTypeMatchesClassification(type: { classificationId: bigint }, classificationId?: string) {
    if (!classificationId) return;

    const parsedClassificationId = parsePositiveBigIntId(classificationId, 'classificationId');

    if (type.classificationId !== parsedClassificationId) {
      throw new BadRequestException('Selected type does not belong to the selected classification.');
    }
  }

  private financialTypeFromClassificationCode(code: string) {
    const matched = getFinancialTypeByClassificationCode(code);

    if (!matched) {
      throw new BadRequestException('Selected responsibility center classification is invalid.');
    }

    return matched;
  }

  private categoryFromTypeName(name: string) {
    const matched = Object.entries(ResponsibilityCenterTypeNameByCategory).find(([, typeName]) => typeName === name);

    if (!matched) {
      throw new BadRequestException('Custom responsibility center types are not supported until type maintenance is enabled.');
    }

    return matched[0] as ResponsibilityCenterCategory;
  }

  private async generateNextCode(
    tx: Prisma.TransactionClient,
    companyId: number,
    type: {
      codePrefix: string;
      classification: { code: string };
    },
  ) {
    const prefix = `${type.classification.code}-${type.codePrefix}`;
    const escapedPrefix = escapeRegExp(prefix);
    const centers = await tx.responsibilityCenter.findMany({
      where: {
        companyId,
        deletedAt: null,
        code: { startsWith: `${prefix}-` },
      },
      select: { code: true },
    });
    let latestSequence = 0;
    const sequencePattern = new RegExp(`^${escapedPrefix}-(\\d+)$`);

    for (const center of centers) {
      const [, sequence] = center.code.match(sequencePattern) ?? [];
      if (!sequence) continue;
      latestSequence = Math.max(latestSequence, Number(sequence));
    }

    return `${prefix}-${String(latestSequence + 1).padStart(3, '0')}`;
  }

  // Deactivating cascades to descendants; activating also activates ancestors.
  private async applyStatusCascade(
    tx: Prisma.TransactionClient,
    companyId: number,
    centerId: bigint,
    parentId: bigint | null,
    status: ResponsibilityCenterStatus,
    userId: number,
  ) {
    const descendantIds = await this.collectDescendantIds(tx, companyId, centerId);
    const ancestorIds = status === ResponsibilityCenterStatus.ACTIVE ? await this.collectAncestorIds(tx, companyId, parentId) : [];

    await tx.responsibilityCenter.updateMany({
      where: { id: { in: [...ancestorIds, ...descendantIds] }, companyId, deletedAt: null },
      data: { status, updatedByUserId: userId },
    });
  }

  private async collectDescendantIds(tx: Prisma.TransactionClient, companyId: number, rootId: bigint) {
    const ids = [rootId];
    const queue = [rootId];

    while (queue.length) {
      const currentId = queue.shift()!;
      const children = await tx.responsibilityCenter.findMany({
        where: {
          companyId,
          parentId: currentId,
          deletedAt: null,
        },
        select: { id: true },
      });

      for (const child of children) {
        ids.push(child.id);
        queue.push(child.id);
      }
    }

    return ids;
  }

  private async collectAncestorIds(tx: Prisma.TransactionClient, companyId: number, parentId: bigint | null) {
    const ids: bigint[] = [];
    let currentParentId = parentId;

    while (currentParentId) {
      const parent = await tx.responsibilityCenter.findFirst({
        where: {
          id: currentParentId,
          companyId,
          deletedAt: null,
        },
        select: { id: true, parentId: true },
      });

      if (!parent) {
        throw new BadRequestException('Cannot activate a responsibility center because its parent no longer exists.');
      }

      ids.unshift(parent.id);
      currentParentId = parent.parentId;
    }

    return ids;
  }

  private mapResponsibilityCenterType(
    type: Prisma.ResponsibilityCenterTypeGetPayload<{
      include: { classification: true };
    }>,
  ) {
    return {
      id: type.id.toString(),
      classificationId: type.classificationId.toString(),
      classificationCode: type.classification.code,
      classificationName: type.classification.name,
      name: type.name,
      codePrefix: type.codePrefix,
      description: type.description,
      sortOrder: type.sortOrder,
      isRequired: type.isRequired,
      status: type.status,
    };
  }
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
