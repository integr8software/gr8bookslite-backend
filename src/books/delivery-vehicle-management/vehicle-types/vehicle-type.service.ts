import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, VehicleType, VehicleTypeStatus } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreateVehicleTypeDto } from './dto/create-vehicle-type.dto';
import { GetVehicleTypeListQueryDto } from './dto/get-vehicle-type-list-query.dto';
import { UpdateVehicleTypeStatusDto } from './dto/update-vehicle-type-status.dto';
import { UpdateVehicleTypeDto } from './dto/update-vehicle-type.dto';
import { mapVehicleType } from './mappers/vehicle-type.mapper';

export const VehicleTypeModuleCode = 'DVT';
const PermissionMessage = 'You do not have permission to manage vehicle types.';
const DuplicateMessage = 'A vehicle type with this code or name already exists.';

@Injectable()
export class VehicleTypeService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findAll(user: AuthUser, query: GetVehicleTypeListQueryDto) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const where = this.buildListWhere(companyId, query);
    const sortBy = query.sortBy ?? 'code';
    const sortDirection = query.sortDirection ?? 'asc';

    const [vehicleTypes, total, statistics] = await Promise.all([
      this.prisma.vehicleType.findMany({
        where,
        orderBy: [{ [sortBy]: sortDirection }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.vehicleType.count({ where }),
      this.getStatistics(companyId),
    ]);

    return {
      vehicleTypes: await this.mapWithAuditUsers(vehicleTypes),
      statistics,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      permissions: getModulePermissions(user, companyId, VehicleTypeModuleCode),
    };
  }

  async findOptions(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    const vehicleTypes = await this.prisma.vehicleType.findMany({
      where: { companyId, deletedAt: null, status: VehicleTypeStatus.ACTIVE },
      select: { id: true, code: true, name: true },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });

    return {
      vehicleTypes: vehicleTypes.map((vehicleType) => ({ id: vehicleType.id.toString(), code: vehicleType.code, name: vehicleType.name })),
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const vehicleType = await this.findOrThrow(companyId, parsePositiveBigIntId(id));

    return {
      vehicleType: (await this.mapWithAuditUsers([vehicleType]))[0],
      permissions: getModulePermissions(user, companyId, VehicleTypeModuleCode),
    };
  }

  async create(user: AuthUser, dto: CreateVehicleTypeDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    const code = this.normalizeCode(dto.code);
    const name = this.normalizeName(dto.name);
    await this.ensureAvailable(companyId, code, name);

    try {
      const vehicleType = await this.prisma.vehicleType.create({
        data: {
          companyId,
          code,
          name,
          description: dto.description?.trim() || null,
          status: dto.status ?? VehicleTypeStatus.ACTIVE,
          createdByUserId: user.id,
        },
      });

      return { message: 'Vehicle type created successfully.', vehicleType: (await this.mapWithAuditUsers([vehicleType]))[0] };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, DuplicateMessage);
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateVehicleTypeDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const vehicleTypeId = parsePositiveBigIntId(id);
    const existing = await this.findOrThrow(companyId, vehicleTypeId);
    const code = dto.code !== undefined ? this.normalizeCode(dto.code) : existing.code;
    const name = dto.name !== undefined ? this.normalizeName(dto.name) : existing.name;
    await this.ensureAvailable(companyId, code, name, vehicleTypeId);

    try {
      const vehicleType = await this.prisma.vehicleType.update({
        where: { id: vehicleTypeId },
        data: {
          code,
          name,
          ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          updatedByUserId: user.id,
        },
      });

      return { message: 'Vehicle type updated successfully.', vehicleType: (await this.mapWithAuditUsers([vehicleType]))[0] };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, DuplicateMessage);
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateVehicleTypeStatusDto) {
    const action = dto.status === VehicleTypeStatus.INACTIVE ? PermissionAction.CANCEL : PermissionAction.UPDATE;
    const companyId = await this.authorize(user, action);
    const vehicleTypeId = parsePositiveBigIntId(id);
    await this.findOrThrow(companyId, vehicleTypeId);

    const vehicleType = await this.prisma.vehicleType.update({
      where: { id: vehicleTypeId },
      data: { status: dto.status, updatedByUserId: user.id },
    });

    return {
      message: `Vehicle type ${dto.status === VehicleTypeStatus.ACTIVE ? 'activated' : 'deactivated'} successfully.`,
      vehicleType: (await this.mapWithAuditUsers([vehicleType]))[0],
    };
  }

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, VehicleTypeModuleCode, action, PermissionMessage);
    return companyId;
  }

  private buildListWhere(companyId: number, query: GetVehicleTypeListQueryDto): Prisma.VehicleTypeWhereInput {
    const search = query.search?.trim();

    return {
      companyId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { code: { contains: search, mode: 'insensitive' } },
              { name: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
  }

  private async getStatistics(companyId: number) {
    const groups = await this.prisma.vehicleType.groupBy({
      by: ['status'],
      where: { companyId, deletedAt: null },
      _count: { _all: true },
    });
    const statistics = { totalVehicleTypes: 0, activeVehicleTypes: 0, inactiveVehicleTypes: 0 };

    for (const group of groups) {
      statistics.totalVehicleTypes += group._count._all;
      if (group.status === VehicleTypeStatus.ACTIVE) statistics.activeVehicleTypes += group._count._all;
      if (group.status === VehicleTypeStatus.INACTIVE) statistics.inactiveVehicleTypes += group._count._all;
    }

    return statistics;
  }

  private async mapWithAuditUsers(vehicleTypes: VehicleType[]) {
    const userNames = await this.core.auditUserNames(vehicleTypes.flatMap((item) => [item.createdByUserId, item.updatedByUserId]));
    return vehicleTypes.map((item) => mapVehicleType(item, userNames));
  }

  private normalizeCode(value: string) {
    const code = value.trim().toUpperCase();
    if (!code) throw new BadRequestException('Vehicle type code is required.');
    return code;
  }

  private normalizeName(value: string) {
    const name = value.trim().replace(/\s+/g, ' ');
    if (!name) throw new BadRequestException('Vehicle type name is required.');
    return name;
  }

  private async findOrThrow(companyId: number, id: bigint) {
    const vehicleType = await this.prisma.vehicleType.findFirst({ where: { id, companyId, deletedAt: null } });
    if (!vehicleType) throw new NotFoundException('Vehicle type not found.');
    return vehicleType;
  }

  private async ensureAvailable(companyId: number, code: string, name: string, excludedId?: bigint) {
    const duplicate = await this.prisma.vehicleType.findFirst({
      where: {
        companyId,
        deletedAt: null,
        id: excludedId ? { not: excludedId } : undefined,
        OR: [{ code: { equals: code, mode: 'insensitive' } }, { name: { equals: name, mode: 'insensitive' } }],
      },
      select: { code: true, name: true },
    });

    if (!duplicate) return;
    if (duplicate.code.toLowerCase() === code.toLowerCase()) {
      throw new ConflictException(`Vehicle type code ${code} already exists.`);
    }
    throw new ConflictException(`Vehicle type name ${name} already exists.`);
  }
}
