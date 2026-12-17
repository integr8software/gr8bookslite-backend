import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ChartAccountStatus, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { MaintenanceTransactionOptions } from '../../../common/constants/transaction.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreateServiceMaintenanceDto } from './dto/create-service-maintenance.dto';
import { GetServiceMaintenanceListQueryDto } from './dto/get-service-maintenance-list-query.dto';
import { UpdateServiceMaintenanceStatusDto } from './dto/update-service-maintenance-status.dto';
import { UpdateServiceMaintenanceDto } from './dto/update-service-maintenance.dto';
import { mapServicesWithAuditUsers } from './mappers/service-maintenance.mapper';
import { ServiceMaintenanceInclude } from './prisma/service-maintenance.include';
import {
  buildServiceMaintenanceListWhere,
  buildServiceMaintenanceOrderBy,
  toCreateServiceMaintenanceData,
  toUpdateServiceMaintenanceData,
  validateServiceMaintenanceInput,
} from './utils/service-maintenance-data.util';
import { findSelectableServiceAccountOrThrow } from './utils/service-maintenance-account.util';

import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { normalizeWhitespace } from '../../../common/utils/string-normalization.util';
const ServicesModuleCode = 'SM';

@Injectable()
export class ServicesService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findAll(user: AuthUser, query: GetServiceMaintenanceListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, ServicesModuleCode, PermissionAction.VIEW, 'You do not have permission to manage service records.');

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = buildServiceMaintenanceListWhere(companyId, query);
    const orderBy = buildServiceMaintenanceOrderBy(query);

    const [services, total, statistics] = await Promise.all([
      this.prisma.serviceMaintenance.findMany({
        where,
        include: ServiceMaintenanceInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.serviceMaintenance.count({ where }),
      this.getStatistics(companyId),
    ]);

    return {
      services: await mapServicesWithAuditUsers(this.core, services),
      statistics,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      permissions: getModulePermissions(user, companyId, ServicesModuleCode, { includeImport: true }),
    };
  }

  /** One service with its permissions; the route `GET :id` already called this method, which was missing. */
  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, ServicesModuleCode, PermissionAction.VIEW, 'You do not have permission to manage service records.');
    const service = await this.findServiceOrThrow(companyId, parsePositiveBigIntId(id));

    return {
      service: (await mapServicesWithAuditUsers(this.core, [service]))[0],
      permissions: getModulePermissions(user, companyId, ServicesModuleCode, { includeImport: true }),
    };
  }

  async create(user: AuthUser, dto: CreateServiceMaintenanceDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, ServicesModuleCode, PermissionAction.CREATE, 'You do not have permission to manage service records.');
    validateServiceMaintenanceInput(dto);
    const accountId = dto.serviceType === ServiceMaintenanceType.PURCHASES ? dto.expenseCoaId : dto.revenueCoaId;
    if (!accountId?.trim()) {
      throw new BadRequestException('Select an Account Title.');
    }
    const serviceName = this.validateServiceName(dto.serviceName);
    await this.ensureServiceNameAvailable(companyId, serviceName);

    try {
      const service = await this.prisma.$transaction(async (tx) => {
        const account = await findSelectableServiceAccountOrThrow(companyId, accountId, dto.serviceType, tx);

        return tx.serviceMaintenance.create({
          data: {
            companyId,
            ...toCreateServiceMaintenanceData(dto, account.id),
            serviceName,
            status: dto.status ?? ChartAccountStatus.ACTIVE,
            createdByUserId: user.id,
          },
          include: ServiceMaintenanceInclude,
        });
      }, MaintenanceTransactionOptions);

      return {
        message: 'Service created successfully.',
        service: (await mapServicesWithAuditUsers(this.core, [service]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A service with this name already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateServiceMaintenanceDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, ServicesModuleCode, PermissionAction.UPDATE, 'You do not have permission to manage service records.');
    validateServiceMaintenanceInput(dto);
    const serviceId = parsePositiveBigIntId(id);
    const currentService = await this.findServiceOrThrow(companyId, serviceId);
    const nextServiceName = dto.serviceName === undefined ? currentService.serviceName : this.validateServiceName(dto.serviceName);

    if (nextServiceName !== currentService.serviceName) {
      await this.ensureServiceNameAvailable(companyId, nextServiceName, serviceId);
    }

    try {
      const service = await this.prisma.$transaction(async (tx) => {
        const nextServiceType = dto.serviceType ?? currentService.serviceType;
        // A legacy auto-generated service keeps its account until the user picks another one.
        // A type change without a new account re-checks the current account against the new type.
        const currentAccountId = currentService.expenseCoaId ?? currentService.revenueCoaId;
        const nextAccountId = (nextServiceType === ServiceMaintenanceType.PURCHASES ? dto.expenseCoaId : dto.revenueCoaId) ?? currentAccountId?.toString();
        if (!nextAccountId) {
          throw new BadRequestException('Select an Account Title.');
        }
        const account = await findSelectableServiceAccountOrThrow(companyId, nextAccountId, nextServiceType, tx);

        return tx.serviceMaintenance.update({
          where: { id: serviceId },
          data: {
            ...toUpdateServiceMaintenanceData(dto, nextServiceType, account.id),
            serviceName: nextServiceName,
            status: dto.status ?? currentService.status,
            updatedByUserId: user.id,
          },
          include: ServiceMaintenanceInclude,
        });
      }, MaintenanceTransactionOptions);

      return {
        message: 'Service updated successfully.',
        service: (await mapServicesWithAuditUsers(this.core, [service]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A service with this name already exists.');
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateServiceMaintenanceStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, ServicesModuleCode, PermissionAction.UPDATE, 'You do not have permission to manage service records.');
    const serviceId = parsePositiveBigIntId(id);
    await this.findServiceOrThrow(companyId, serviceId);

    // The linked chart account belongs to the Chart of Accounts; its status is not changed here.
    const service = await this.prisma.serviceMaintenance.update({
      where: { id: serviceId },
      data: {
        status: dto.status,
        updatedByUserId: user.id,
      },
      include: ServiceMaintenanceInclude,
    });

    return {
      message: dto.status === ChartAccountStatus.ACTIVE ? 'Service activated successfully.' : 'Service inactivated successfully.',
      service: (await mapServicesWithAuditUsers(this.core, [service]))[0],
    };
  }

  private async getStatistics(companyId: number) {
    const [statusGroups, accountTitleGroups] = await Promise.all([
      this.prisma.serviceMaintenance.groupBy({
        by: ['status'],
        where: { companyId, deletedAt: null },
        _count: { _all: true },
      }),
      this.prisma.serviceMaintenance.groupBy({
        by: ['revenueCoaId', 'expenseCoaId'],
        where: { companyId, deletedAt: null },
        _count: { _all: true },
      }),
    ]);

    return {
      totalServices: statusGroups.reduce((total, group) => total + group._count._all, 0),
      activeServices: statusGroups.filter((group) => group.status === ChartAccountStatus.ACTIVE).reduce((total, group) => total + group._count._all, 0),
      inactiveServices: statusGroups.filter((group) => group.status === ChartAccountStatus.INACTIVE).reduce((total, group) => total + group._count._all, 0),
      accountTitles: accountTitleGroups.length,
    };
  }

  private async findServiceOrThrow(companyId: number, serviceId: bigint) {
    const service = await this.prisma.serviceMaintenance.findFirst({
      where: { id: serviceId, companyId, deletedAt: null },
      include: ServiceMaintenanceInclude,
    });

    if (!service) {
      throw new NotFoundException('Service not found.');
    }

    return service;
  }

  private validateServiceName(value: string) {
    const serviceName = normalizeWhitespace(value);

    if (!serviceName) {
      throw new BadRequestException('Service name is required.');
    }

    return serviceName;
  }

  private async ensureServiceNameAvailable(companyId: number, serviceName: string, excludedServiceId?: bigint) {
    const existingService = await this.prisma.serviceMaintenance.findFirst({
      where: {
        companyId,
        id: excludedServiceId ? { not: excludedServiceId } : undefined,
        serviceName: { equals: serviceName, mode: 'insensitive' },
        deletedAt: null,
      },
      select: { id: true },
    });

    if (existingService) {
      throw new ConflictException('A service with this name already exists.');
    }
  }
}
