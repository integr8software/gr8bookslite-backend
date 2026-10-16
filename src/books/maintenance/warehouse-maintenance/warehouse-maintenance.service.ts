import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { Prisma, TransactionNumberInputMode, WarehouseBranchAvailabilityMode, WarehouseStatus } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { resolveAuditUserNames } from '../../../common/utils/audit-user.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreateWarehouseDto } from './dto/create-warehouse.dto';
import { GetWarehouseListQueryDto } from './dto/get-warehouse-list-query.dto';
import { UpdateWarehouseDto } from './dto/update-warehouse.dto';
import { mapWarehouse } from './mappers/warehouse-maintenance.mapper';
import { WarehouseMaintenanceInclude } from './prisma/warehouse-maintenance.include';
import { seedCompanyWarehouseMaintenanceDefaults } from './seed/warehouse-maintenance.seed';
import type { WarehouseMaintenanceWithBranches } from './types/warehouse-maintenance-with-branches.type';
import {
  findTransactionNumberForCompanyBranch,
  generateTransactionNumberForCompanyBranch,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
const WarehouseMaintenanceModuleCode = 'WM';

@Injectable()
export class WarehouseMaintenanceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findAll(user: AuthUser, query: GetWarehouseListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, WarehouseMaintenanceModuleCode, PermissionAction.VIEW, 'You do not have permission to manage warehouses.');
    await this.ensureDefaultRows(companyId);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = await this.buildListWhere(companyId, query);
    const orderBy = this.buildOrderBy(query);

    const [warehouses, total, statistics] = await Promise.all([
      this.prisma.warehouse.findMany({
        where,
        include: WarehouseMaintenanceInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.warehouse.count({ where }),
      this.getStatistics(companyId),
    ]);

    return {
      warehouses: await this.mapWarehousesWithAuditUsers(warehouses),
      statistics,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      permissions: getModulePermissions(user, companyId, WarehouseMaintenanceModuleCode),
    };
  }

  async findOptions(user: AuthUser, query: GetWarehouseListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    await this.ensureDefaultRows(companyId);
    const search = query.search?.trim();
    const filters: Prisma.WarehouseWhereInput[] = [];

    if (query.branchUnitId) {
      filters.push({
        OR: [
          { branchAvailabilityMode: WarehouseBranchAvailabilityMode.ALL },
          {
            branchAvailabilityMode: WarehouseBranchAvailabilityMode.SPECIFIC,
            branches: { some: { unitId: query.branchUnitId } },
          },
          {
            branchAvailabilityMode: WarehouseBranchAvailabilityMode.EXCEPT,
            branches: { none: { unitId: query.branchUnitId } },
          },
        ],
      });
    }

    if (search) {
      filters.push({
        OR: [{ code: { contains: search, mode: 'insensitive' } }, { name: { contains: search, mode: 'insensitive' } }],
      });
    }

    const warehouses = await this.prisma.warehouse.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: WarehouseStatus.ACTIVE,
        ...(filters.length > 0 ? { AND: filters } : {}),
      },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });

    return {
      warehouses: warehouses.map((warehouse) => ({
        id: warehouse.id.toString(),
        code: warehouse.code,
        name: warehouse.name,
        status: warehouse.status,
      })),
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, WarehouseMaintenanceModuleCode, PermissionAction.VIEW, 'You do not have permission to manage warehouses.');
    await this.ensureDefaultRows(companyId);

    const warehouse = await this.findWarehouseOrThrow(companyId, parsePositiveBigIntId(id));

    return {
      warehouse: (await this.mapWarehousesWithAuditUsers([warehouse]))[0],
      permissions: getModulePermissions(user, companyId, WarehouseMaintenanceModuleCode),
    };
  }

  async create(user: AuthUser, dto: CreateWarehouseDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, WarehouseMaintenanceModuleCode, PermissionAction.CREATE, 'You do not have permission to manage warehouses.');
    await this.ensureDefaultRows(companyId);

    const branchAvailabilityMode = dto.branchAvailabilityMode ?? WarehouseBranchAvailabilityMode.SPECIFIC;
    const branchUnitIds = await this.resolveBranchUnitIds(companyId, dto.branchUnitIds, branchAvailabilityMode);
    const name = dto.name.trim();

    await this.ensureNameAvailable(companyId, name);

    try {
      const warehouse = await this.prisma.$transaction(async (tx) => {
        const code = await this.resolveWarehouseCodeForCreate(tx, {
          branchUnitId: await this.resolveNumberingBranchUnitId(companyId, branchUnitIds),
          companyId,
          requestedCode: dto.code,
        });
        const created = await tx.warehouse.create({
          data: {
            companyId,
            code,
            name,
            managerName: cleanOptional(dto.managerName),
            status: dto.status ?? WarehouseStatus.ACTIVE,
            branchAvailabilityMode,
            address: cleanOptional(dto.address),
            contactNo: cleanOptional(dto.contactNo),
            description: cleanOptional(dto.description),
            createdByUserId: user.id,
            branches: {
              create: branchUnitIds.map((unitId) => ({ unitId })),
            },
          },
        });

        return tx.warehouse.findUniqueOrThrow({
          where: { id: created.id },
          include: WarehouseMaintenanceInclude,
        });
      });

      return {
        message: 'Warehouse created successfully.',
        warehouse: (await this.mapWarehousesWithAuditUsers([warehouse]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'This warehouse already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateWarehouseDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, WarehouseMaintenanceModuleCode, PermissionAction.UPDATE, 'You do not have permission to manage warehouses.');
    await this.ensureDefaultRows(companyId);
    const warehouseId = parsePositiveBigIntId(id);

    const existingWarehouse = await this.findWarehouseOrThrow(companyId, warehouseId);

    if (dto.code !== undefined && dto.code.trim().length === 0) {
      throw new BadRequestException('Warehouse code cannot be empty.');
    }
    if (dto.name !== undefined) {
      await this.ensureNameAvailable(companyId, dto.name.trim(), warehouseId);
    }
    if (dto.code !== undefined && dto.code.trim().toUpperCase() !== existingWarehouse.code.toUpperCase()) {
      await this.ensureWarehouseCodeCanBeUpdated(companyId, existingWarehouse, dto.code, warehouseId);
    }
    const branchAvailabilityMode = dto.branchAvailabilityMode ?? existingWarehouse.branchAvailabilityMode;
    const branchUnitIds =
      dto.branchUnitIds === undefined && dto.branchAvailabilityMode === undefined
        ? undefined
        : await this.resolveBranchUnitIds(companyId, dto.branchUnitIds ?? existingWarehouse.branches.map((branch) => branch.unitId), branchAvailabilityMode);

    try {
      const warehouse = await this.prisma.$transaction(async (tx) => {
        if (branchUnitIds) {
          await tx.warehouseBranch.deleteMany({
            where: { warehouseId },
          });
        }

        const updated = await tx.warehouse.update({
          where: { id: warehouseId },
          data: {
            ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(dto.managerName !== undefined ? { managerName: cleanOptional(dto.managerName) } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.branchAvailabilityMode !== undefined ? { branchAvailabilityMode } : {}),
            ...(dto.address !== undefined ? { address: cleanOptional(dto.address) } : {}),
            ...(dto.contactNo !== undefined ? { contactNo: cleanOptional(dto.contactNo) } : {}),
            ...(dto.description !== undefined ? { description: cleanOptional(dto.description) } : {}),
            updatedByUserId: user.id,
            ...(branchUnitIds
              ? {
                  branches: {
                    create: branchUnitIds.map((unitId) => ({ unitId })),
                  },
                }
              : {}),
          },
        });

        return tx.warehouse.findUniqueOrThrow({
          where: { id: updated.id },
          include: WarehouseMaintenanceInclude,
        });
      });

      return {
        message: 'Warehouse updated successfully.',
        warehouse: (await this.mapWarehousesWithAuditUsers([warehouse]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'This warehouse already exists.');
      throw error;
    }
  }

  private async buildListWhere(companyId: number, query: GetWarehouseListQueryDto): Promise<Prisma.WarehouseWhereInput> {
    const search = query.search?.trim();
    const filters: Prisma.WarehouseWhereInput[] = [];

    if (query.branchUnitId) {
      filters.push({
        OR: [
          { branchAvailabilityMode: WarehouseBranchAvailabilityMode.ALL },
          {
            branchAvailabilityMode: WarehouseBranchAvailabilityMode.SPECIFIC,
            branches: {
              some: {
                unitId: query.branchUnitId,
              },
            },
          },
          {
            branchAvailabilityMode: WarehouseBranchAvailabilityMode.EXCEPT,
            branches: {
              none: {
                unitId: query.branchUnitId,
              },
            },
          },
        ],
      });
    }

    if (search) {
      filters.push({
        OR: [
          { code: { contains: search, mode: 'insensitive' } },
          { name: { contains: search, mode: 'insensitive' } },
          { managerName: { contains: search, mode: 'insensitive' } },
          { address: { contains: search, mode: 'insensitive' } },
          { contactNo: { contains: search, mode: 'insensitive' } },
          {
            branches: {
              some: {
                unitId: {
                  in: (
                    await this.core.findManyCompanyUnits({ where: { companyId, name: { contains: search, mode: 'insensitive' } }, select: { id: true } })
                  ).map((unit) => unit.id),
                },
              },
            },
          },
        ],
      });
    }

    return {
      companyId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(filters.length > 0 ? { AND: filters } : {}),
    };
  }

  private buildOrderBy(query: GetWarehouseListQueryDto): Prisma.WarehouseOrderByWithRelationInput[] {
    const sortBy = query.sortBy ?? 'name';
    const sortDirection = query.sortDirection ?? 'asc';

    return [{ [sortBy]: sortDirection }, { id: 'asc' }];
  }

  private getStatistics(companyId: number) {
    return this.prisma.warehouse
      .groupBy({
        by: ['status'],
        where: { companyId, deletedAt: null },
        _count: { _all: true },
      })
      .then((groups) => {
        const statistics = {
          totalWarehouses: 0,
          activeWarehouses: 0,
          inactiveWarehouses: 0,
        };

        for (const group of groups) {
          const count = group._count._all;
          statistics.totalWarehouses += count;
          if (group.status === WarehouseStatus.ACTIVE) {
            statistics.activeWarehouses += count;
          }
          if (group.status === WarehouseStatus.INACTIVE) {
            statistics.inactiveWarehouses += count;
          }
        }

        return statistics;
      });
  }

  private async mapWarehousesWithAuditUsers(warehouses: WarehouseMaintenanceWithBranches[]) {
    const userNames = await resolveAuditUserNames(
      this.core,
      warehouses.flatMap((warehouse) => [warehouse.createdByUserId, warehouse.updatedByUserId]),
    );

    const units = await this.core.findManyCompanyUnits({
      where: {
        companyId: { in: [...new Set(warehouses.map((row) => row.companyId))] },
        id: { in: [...new Set(warehouses.flatMap((row) => row.branches.map((branch) => branch.unitId)))] },
      },
      orderBy: { name: 'asc' },
    });
    const byId = new Map(units.map((unit, rank) => [unit.id, { unit, rank }]));
    return warehouses.map((warehouse) => {
      const branches = warehouse.branches
        .map((branch) => {
          const match = byId.get(branch.unitId);
          if (!match || match.unit.companyId !== warehouse.companyId) throw new Error('Warehouse branch is missing from its Core company.');
          return { ...branch, ...match };
        })
        .sort((a, b) => a.rank - b.rank);
      return mapWarehouse({ ...warehouse, branches }, userNames);
    });
  }

  private async ensureDefaultRows(companyId: number) {
    const headOffice = await this.core.findFirstCompanyUnit({
      where: { companyId, type: CompanyUnitType.HEAD_OFFICE, isActive: true },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    await this.prisma.$transaction((tx) => seedCompanyWarehouseMaintenanceDefaults(tx, companyId, headOffice?.id ?? null));
  }

  private async resolveBranchUnitIds(companyId: number, branchUnitIds: number[] | undefined, branchAvailabilityMode: WarehouseBranchAvailabilityMode) {
    const requestedUnitIds = [...new Set(branchUnitIds ?? [])];

    if (branchAvailabilityMode === WarehouseBranchAvailabilityMode.ALL) {
      return [];
    }

    if (branchAvailabilityMode === WarehouseBranchAvailabilityMode.SPECIFIC && requestedUnitIds.length === 0) {
      throw new BadRequestException('Choose at least one branch for specific warehouse availability.');
    }

    if (requestedUnitIds.length === 0) {
      return [];
    }

    const units = await this.core.findManyCompanyUnits({
      where: {
        id: { in: requestedUnitIds },
        companyId,
        isActive: true,
      },
      select: { id: true },
    });
    const validUnitIds = new Set(units.map((unit) => unit.id));

    if (units.length !== requestedUnitIds.length || requestedUnitIds.some((unitId) => !validUnitIds.has(unitId))) {
      throw new BadRequestException('Select active branches that belong to the active company.');
    }

    return requestedUnitIds;
  }

  private async resolveNumberingBranchUnitId(companyId: number, branchUnitIds: number[]) {
    const requestedBranchUnitId = branchUnitIds[0];

    if (requestedBranchUnitId) {
      return requestedBranchUnitId;
    }

    const headOffice = await this.core.findFirstCompanyUnit({
      where: {
        companyId,
        type: CompanyUnitType.HEAD_OFFICE,
        isActive: true,
      },
      orderBy: { id: 'asc' },
      select: { id: true },
    });

    if (!headOffice) {
      throw new BadRequestException('Create an active head office before adding warehouses.');
    }

    return headOffice.id;
  }

  private async resolveWarehouseCodeForCreate(
    tx: Prisma.TransactionClient,
    {
      branchUnitId,
      companyId,
      requestedCode,
    }: {
      branchUnitId: number;
      companyId: number;
      requestedCode?: string;
    },
  ): Promise<string> {
    const sequence = await findTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: WarehouseMaintenanceModuleCode,
      },
      this.core.numberingReferences(),
    );

    if (sequence?.inputMode === TransactionNumberInputMode.MANUAL) {
      const normalizedCode = requestedCode?.trim() ?? '';

      if (!normalizedCode) {
        throw new BadRequestException('Warehouse code is required for manual numbering.');
      }

      await this.ensureCodeAvailable(companyId, normalizedCode);
      return normalizedCode;
    }

    const generated = await generateTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        createDefaultIfMissing: true,
        companyId,
        moduleCode: WarehouseMaintenanceModuleCode,
        isIssued: (transactionNumber) =>
          tx.warehouse
            .findFirst({
              where: {
                companyId,
                code: { equals: transactionNumber, mode: 'insensitive' },
              },
              select: { id: true },
            })
            .then(Boolean),
      },
      this.core.numberingReferences(),
    );

    return generated.transactionNumber;
  }

  private async ensureWarehouseCodeCanBeUpdated(companyId: number, warehouse: WarehouseMaintenanceWithBranches, requestedCode: string, warehouseId: bigint) {
    const branchUnitId = (
      await this.core.findFirstCompanyUnit({
        where: { companyId, id: { in: warehouse.branches.map((branch) => branch.unitId) } },
        orderBy: { name: 'asc' },
        select: { id: true },
      })
    )?.id;

    if (branchUnitId) {
      const sequence = await findTransactionNumberForCompanyBranch(
        this.prisma,
        {
          branchUnitId,
          companyId,
          moduleCode: WarehouseMaintenanceModuleCode,
        },
        this.core.numberingReferences(),
      );

      if (sequence?.inputMode === TransactionNumberInputMode.AUTO) {
        throw new BadRequestException('Warehouse code is auto-generated by Maintenance Registry and cannot be changed manually.');
      }
    }

    await this.ensureCodeAvailable(companyId, requestedCode, warehouseId);
  }

  private async findWarehouseOrThrow(companyId: number, warehouseId: bigint) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: {
        id: warehouseId,
        companyId,
        deletedAt: null,
      },
      include: WarehouseMaintenanceInclude,
    });

    if (!warehouse) {
      throw new NotFoundException('Warehouse not found.');
    }

    return warehouse;
  }

  private async ensureNameAvailable(companyId: number, name: string, excludedWarehouseId?: bigint) {
    const normalizedName = name.trim();

    if (!normalizedName) {
      throw new BadRequestException('Warehouse name is required.');
    }

    const existingWarehouse = await this.prisma.warehouse.findFirst({
      where: {
        companyId,
        deletedAt: null,
        id: excludedWarehouseId ? { not: excludedWarehouseId } : undefined,
        name: { equals: normalizedName, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (existingWarehouse) {
      throw new ConflictException('A warehouse with this name already exists.');
    }
  }

  private async ensureCodeAvailable(companyId: number, code: string, excludedWarehouseId?: bigint) {
    const normalizedCode = code.trim();

    if (!normalizedCode) {
      throw new BadRequestException('Warehouse code is required.');
    }

    const existingWarehouse = await this.prisma.warehouse.findFirst({
      where: {
        companyId,
        deletedAt: null,
        id: excludedWarehouseId ? { not: excludedWarehouseId } : undefined,
        code: { equals: normalizedCode, mode: 'insensitive' },
      },
      select: { id: true },
    });

    if (existingWarehouse) {
      throw new ConflictException('A warehouse with this code already exists.');
    }
  }

  private async createAvailableWarehouseCode(companyId: number, baseCode: string) {
    const normalizedBaseCode = baseCode.trim().toUpperCase().slice(0, 80);
    let candidate = normalizedBaseCode;
    let suffix = 2;

    if (!candidate) {
      throw new BadRequestException('Warehouse code is required.');
    }

    while (
      await this.prisma.warehouse.findFirst({
        where: {
          companyId,
          deletedAt: null,
          code: { equals: candidate, mode: 'insensitive' },
        },
        select: { id: true },
      })
    ) {
      const suffixText = `-${suffix}`;
      candidate = `${normalizedBaseCode.slice(0, 80 - suffixText.length)}${suffixText}`;
      suffix += 1;
    }

    return candidate;
  }
}
