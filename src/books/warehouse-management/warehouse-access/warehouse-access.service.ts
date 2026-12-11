import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { WarehouseAccessLookupService } from './lookups/warehouse-access-lookup.service';
import { BadRequestException, ConflictException, ServiceUnavailableException, Injectable, NotFoundException } from '@nestjs/common';
import { MembershipStatus, UserStatus } from '#gr8neo/prisma/core';
import { Prisma, WarehouseAccessLevel, WarehouseAccessStatus } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';

import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreateWarehouseAccessDto } from './dto/create-warehouse-access.dto';
import { GetWarehouseAccessDirectoryQueryDto } from './dto/get-warehouse-access-directory-query.dto';
import { GetWarehouseAccessListQueryDto } from './dto/get-warehouse-access-list-query.dto';
import { UpdateWarehouseAccessDto } from './dto/update-warehouse-access.dto';
import { mapWarehouseAccess } from './mappers/warehouse-access.mapper';
import { WarehouseAccessInclude } from './prisma/warehouse-access.include';
import type { WarehouseAccessWithRelations } from './types/warehouse-access-with-relations.type';
import { deriveWarehouseAccessLevel, normalizeWarehouseAccessPermissions } from './utils/warehouse-access-permission.util';

import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
const WarehouseAccessModuleCode = 'WA';

@Injectable()
export class WarehouseAccessService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly directory: WarehouseAccessLookupService,
  ) {}

  async findAll(user: AuthUser, query: GetWarehouseAccessListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, WarehouseAccessModuleCode, PermissionAction.VIEW, 'You do not have permission to manage warehouse access.');

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = await this.buildListWhere(companyId, query);
    const orderBy = this.buildOrderBy(query);
    // Resolve the complete filtered identifier set before pagination for Core-name ordering.
    // No rows are filtered or sorted after a paginated Books query.
    let pageIds: bigint[] | undefined;
    if (query.sortBy === 'user') {
      const candidates = await this.prisma.warehouseAccess.findMany({ where, select: { id: true, userId: true } });
      const ranks = await this.core.userNameRanks(
        candidates.map((row) => row.userId),
        query.sortDirection ?? 'asc',
      );
      if (candidates.some((row) => !ranks.has(row.userId))) throw new ServiceUnavailableException('Warehouse access references a missing Core user.');
      candidates.sort((a, b) => {
        const difference = ranks.get(a.userId)! - ranks.get(b.userId)!;
        return difference < 0n ? -1 : difference > 0n ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
      pageIds = candidates.slice(skip, skip + limit).map((row) => row.id);
    }

    const [warehouseAccess, total, statistics] = await Promise.all([
      this.prisma.warehouseAccess.findMany({
        where: pageIds ? { AND: [where, { id: { in: pageIds } }] } : where,
        include: WarehouseAccessInclude,
        orderBy: pageIds ? undefined : orderBy,
        skip: pageIds ? undefined : skip,
        take: pageIds ? undefined : limit,
      }),
      this.prisma.warehouseAccess.count({ where }),
      this.getStatistics(companyId),
    ]);

    return {
      warehouseAccess: await this.mapWarehouseAccessWithAuditUsers(
        pageIds ? pageIds.map((id) => warehouseAccess.find((row) => row.id === id)!).filter(Boolean) : warehouseAccess,
      ),
      statistics,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      permissions: getModulePermissions(user, companyId, WarehouseAccessModuleCode, { includeDelete: true }),
    };
  }

  async findDirectoryUsers(user: AuthUser, query: GetWarehouseAccessDirectoryQueryDto) {
    return this.directory.findDirectoryUsersForCompanyUser(user, query);
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, WarehouseAccessModuleCode, PermissionAction.VIEW, 'You do not have permission to manage warehouse access.');
    const access = await this.findWarehouseAccessOrThrow(companyId, parsePositiveBigIntId(id));

    return {
      warehouseAccess: (await this.mapWarehouseAccessWithAuditUsers([access]))[0],
      permissions: getModulePermissions(user, companyId, WarehouseAccessModuleCode, { includeDelete: true }),
    };
  }

  async create(user: AuthUser, dto: CreateWarehouseAccessDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, WarehouseAccessModuleCode, PermissionAction.CREATE, 'You do not have permission to manage warehouse access.');
    this.ensureNoDuplicateAssignments(dto);

    const warehouseIds = dto.assignments.map((assignment) => parsePositiveBigIntId(assignment.warehouseId, 'warehouseId'));
    const userIds = [...new Set(dto.assignments.map((assignment) => assignment.userId))];
    await Promise.all([this.ensureWarehousesExist(companyId, warehouseIds), this.ensureUsersBelongToCompany(companyId, userIds)]);
    await this.ensureAssignmentsAvailable(companyId, dto, warehouseIds);

    try {
      const warehouseAccess = await this.prisma.$transaction(async (tx) => {
        await tx.warehouseAccess.createMany({
          data: dto.assignments.map((assignment, index) => {
            const permissions = normalizeWarehouseAccessPermissions(assignment.accessLevel, assignment.permissions);

            return {
              accessLevel: assignment.accessLevel ?? deriveWarehouseAccessLevel(permissions),
              companyId,
              createdByUserId: user.id,
              permissions,
              status: assignment.status ?? WarehouseAccessStatus.ACTIVE,
              userId: assignment.userId,
              warehouseId: warehouseIds[index],
            };
          }),
        });

        return tx.warehouseAccess.findMany({
          where: {
            companyId,
            OR: dto.assignments.map((assignment, index) => ({
              userId: assignment.userId,
              warehouseId: warehouseIds[index],
            })),
          },
          include: WarehouseAccessInclude,
          orderBy: [{ warehouse: { name: 'asc' } }, { id: 'asc' }],
        });
      });

      return {
        message: `${warehouseAccess.length} warehouse access assignment${warehouseAccess.length === 1 ? '' : 's'} created successfully.`,
        warehouseAccess: await this.mapWarehouseAccessWithAuditUsers(await this.orderCreatedAssignments(warehouseAccess)),
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'Warehouse access assignment already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateWarehouseAccessDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, WarehouseAccessModuleCode, PermissionAction.UPDATE, 'You do not have permission to manage warehouse access.');
    const accessId = parsePositiveBigIntId(id);

    await this.findWarehouseAccessOrThrow(companyId, accessId);

    const permissions = dto.permissions ? normalizeWarehouseAccessPermissions(dto.accessLevel, dto.permissions) : undefined;

    try {
      const access = await this.prisma.warehouseAccess.update({
        where: {
          id: accessId,
        },
        data: {
          ...(permissions ? { permissions } : {}),
          ...(dto.accessLevel !== undefined || permissions ? { accessLevel: dto.accessLevel ?? deriveWarehouseAccessLevel(permissions ?? []) } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          updatedByUserId: user.id,
        },
        include: WarehouseAccessInclude,
      });

      return {
        message: 'Warehouse access updated successfully.',
        warehouseAccess: (await this.mapWarehouseAccessWithAuditUsers([access]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'Warehouse access assignment already exists.');
      throw error;
    }
  }

  async revoke(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, WarehouseAccessModuleCode, PermissionAction.CANCEL, 'You do not have permission to manage warehouse access.');
    const accessId = parsePositiveBigIntId(id);
    const access = await this.findWarehouseAccessOrThrow(companyId, accessId);

    await this.prisma.warehouseAccess.delete({
      where: {
        id: access.id,
      },
    });

    return {
      message: 'Warehouse access revoked successfully.',
      warehouseAccess: (await this.mapWarehouseAccessWithAuditUsers([access]))[0],
    };
  }

  private async buildListWhere(companyId: number, query: GetWarehouseAccessListQueryDto): Promise<Prisma.WarehouseAccessWhereInput> {
    const search = query.search?.trim();
    const filters: Prisma.WarehouseAccessWhereInput[] = [];

    if (query.warehouseId) {
      filters.push({ warehouseId: parsePositiveBigIntId(query.warehouseId, 'warehouseId') });
    }

    if (query.branchUnitId) {
      filters.push({
        warehouse: {
          branches: {
            some: {
              unitId: query.branchUnitId,
            },
          },
        },
      });
    }

    if (search) {
      const users = await this.core.findManyUsers({
        where: { OR: [{ name: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }] },
        select: { id: true },
      });
      filters.push({
        OR: [
          { warehouse: { code: { contains: search, mode: 'insensitive' } } },
          { warehouse: { name: { contains: search, mode: 'insensitive' } } },
          { userId: { in: users.map((user) => user.id) } },
        ],
      });
    }

    return {
      companyId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.permission ? { permissions: { has: query.permission } } : {}),
      ...(filters.length > 0 ? { AND: filters } : {}),
    };
  }

  private buildOrderBy(query: GetWarehouseAccessListQueryDto): Prisma.WarehouseAccessOrderByWithRelationInput[] {
    const sortBy = query.sortBy ?? 'warehouse';
    const sortDirection = query.sortDirection ?? 'asc';

    if (sortBy === 'warehouse') {
      return [{ warehouse: { name: sortDirection } }, { id: 'asc' }];
    }

    if (sortBy === 'user') {
      return [{ id: 'asc' }]; // Core ordering is resolved before the paginated query.
    }

    return [{ [sortBy]: sortDirection }, { id: 'asc' }];
  }

  private getStatistics(companyId: number) {
    return this.prisma.warehouseAccess
      .groupBy({
        by: ['status', 'accessLevel'],
        where: {
          companyId,
        },
        _count: {
          _all: true,
        },
      })
      .then((groups) => {
        const statistics = {
          totalAssignments: 0,
          activeAssignments: 0,
          inactiveAssignments: 0,
          managerAssignments: 0,
          pickerAssignments: 0,
          viewerAssignments: 0,
        };

        for (const group of groups) {
          const count = group._count._all;

          statistics.totalAssignments += count;
          if (group.status === WarehouseAccessStatus.ACTIVE) statistics.activeAssignments += count;
          if (group.status === WarehouseAccessStatus.INACTIVE) statistics.inactiveAssignments += count;
          if (group.accessLevel === WarehouseAccessLevel.MANAGER) statistics.managerAssignments += count;
          if (group.accessLevel === WarehouseAccessLevel.PICKER) statistics.pickerAssignments += count;
          if (group.accessLevel === WarehouseAccessLevel.VIEWER) statistics.viewerAssignments += count;
        }

        return statistics;
      });
  }

  private async orderCreatedAssignments(records: WarehouseAccessWithRelations[]) {
    const ranks = await this.core.userNameRanks(
      records.map((row) => row.userId),
      'asc',
    );
    const warehouseOrder = new Map<string, number>();
    for (const row of records) if (!warehouseOrder.has(row.warehouse.name)) warehouseOrder.set(row.warehouse.name, warehouseOrder.size);
    return [...records].sort((a, b) => {
      const warehouseDifference = warehouseOrder.get(a.warehouse.name)! - warehouseOrder.get(b.warehouse.name)!;
      if (warehouseDifference) return warehouseDifference;
      const difference = (ranks.get(a.userId) ?? 0n) - (ranks.get(b.userId) ?? 0n);
      return difference < 0n ? -1 : difference > 0n ? 1 : 0;
    });
  }

  private async mapWarehouseAccessWithAuditUsers(records: WarehouseAccessWithRelations[]) {
    const [userNames, users] = await Promise.all([
      this.core.auditUserNames(records.flatMap((access) => [access.createdByUserId, access.updatedByUserId])),
      this.core.users(records.map((access) => access.userId)),
    ]);
    const byId = new Map(users.map((user) => [user.id, user]));
    return records.map((access) => {
      const user = byId.get(access.userId);
      if (!user) throw new ServiceUnavailableException('Warehouse access references a missing Core user.');
      return mapWarehouseAccess({ ...access, user }, userNames);
    });
  }

  private ensureNoDuplicateAssignments(dto: CreateWarehouseAccessDto) {
    const keys = new Set<string>();

    for (const assignment of dto.assignments) {
      const key = `${assignment.warehouseId}:${assignment.userId}`;

      if (keys.has(key)) {
        throw new BadRequestException('Duplicate warehouse access assignment in request.');
      }

      keys.add(key);
    }
  }

  private async ensureAssignmentsAvailable(companyId: number, dto: CreateWarehouseAccessDto, warehouseIds: bigint[]) {
    const existingAssignments = await this.prisma.warehouseAccess.findMany({
      where: {
        companyId,
        OR: dto.assignments.map((assignment, index) => ({
          userId: assignment.userId,
          warehouseId: warehouseIds[index],
        })),
      },
      include: WarehouseAccessInclude,
      take: 1,
    });

    if (existingAssignments.length > 0) {
      const existing = existingAssignments[0];

      throw new ConflictException(`${(await this.core.users([existing.userId]))[0]?.name ?? 'User'} already has access to ${existing.warehouse.name}.`);
    }
  }

  private async ensureWarehousesExist(companyId: number, warehouseIds: bigint[]) {
    const uniqueWarehouseIds = [...new Set(warehouseIds)];
    const warehouses = await this.prisma.warehouse.findMany({
      where: {
        id: {
          in: uniqueWarehouseIds,
        },
        companyId,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });

    if (warehouses.length !== uniqueWarehouseIds.length) {
      throw new BadRequestException('Select warehouses that belong to the active company.');
    }
  }

  private async ensureUsersBelongToCompany(companyId: number, userIds: number[]) {
    const memberships = await this.core.findManyMemberships({
      where: {
        companyId,
        userId: {
          in: userIds,
        },
        status: MembershipStatus.ACTIVE,
        user: {
          status: UserStatus.ACTIVE,
        },
      },
      select: {
        userId: true,
      },
    });

    if (memberships.length !== userIds.length) {
      throw new BadRequestException('Select active users that belong to the active company.');
    }
  }

  private async findWarehouseAccessOrThrow(companyId: number, accessId: bigint) {
    const access = await this.prisma.warehouseAccess.findFirst({
      where: {
        id: accessId,
        companyId,
      },
      include: WarehouseAccessInclude,
    });

    if (!access) {
      throw new NotFoundException('Warehouse access assignment not found.');
    }

    return access;
  }
}
