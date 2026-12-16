import { BadRequestException } from '@nestjs/common';
import { Prisma, ServiceAccountSetupMode, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { CreateServiceMaintenanceDto } from '../dto/create-service-maintenance.dto';
import { GetServiceMaintenanceListQueryDto } from '../dto/get-service-maintenance-list-query.dto';
import { UpdateServiceMaintenanceDto } from '../dto/update-service-maintenance.dto';

export function buildServiceMaintenanceListWhere(companyId: number, query: GetServiceMaintenanceListQueryDto): Prisma.ServiceMaintenanceWhereInput {
  const search = query.search?.trim();

  return {
    companyId,
    deletedAt: null,
    ...(query.status ? { status: query.status } : {}),
    ...(query.accountSetupMode ? { accountSetupMode: query.accountSetupMode } : {}),
    ...(query.serviceType ? { serviceType: query.serviceType } : {}),
    ...(search
      ? {
          OR: [
            { serviceName: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
            {
              revenueCoa: {
                accountCode: { contains: search, mode: 'insensitive' },
              },
            },
            {
              revenueCoa: {
                accountTitle: { contains: search, mode: 'insensitive' },
              },
            },
            { expenseCoa: { accountCode: { contains: search, mode: 'insensitive' } } },
            { expenseCoa: { accountTitle: { contains: search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
}

export function buildServiceMaintenanceOrderBy(query: GetServiceMaintenanceListQueryDto): Prisma.ServiceMaintenanceOrderByWithRelationInput[] {
  const sortBy = query.sortBy ?? 'serviceName';
  const sortDirection = query.sortDirection ?? 'asc';

  return [{ [sortBy]: sortDirection }, { id: 'asc' }];
}

export function validateServiceMaintenanceInput(dto: CreateServiceMaintenanceDto | UpdateServiceMaintenanceDto) {
  if (dto.serviceName !== undefined && !dto.serviceName.trim()) {
    throw new BadRequestException('Service name is required.');
  }

  // A service links an existing posting account (decision 2026-12-11); an update may keep the current one.
  if ((dto.revenueCoaId !== undefined && !dto.revenueCoaId?.trim()) || (dto.expenseCoaId !== undefined && !dto.expenseCoaId?.trim())) {
    throw new BadRequestException('Select an Account Title.');
  }
}

export function resolveServiceRevenueAccountTitle(serviceName: string) {
  return serviceName.trim();
}

// The account goes in the column for the service type; the other column is cleared.
export function toServiceAccountColumns(serviceType: ServiceMaintenanceType, accountId: bigint) {
  return serviceType === ServiceMaintenanceType.PURCHASES ? { revenueCoaId: null, expenseCoaId: accountId } : { revenueCoaId: accountId, expenseCoaId: null };
}

export function toCreateServiceMaintenanceData(dto: CreateServiceMaintenanceDto, accountId: bigint) {
  return {
    serviceName: dto.serviceName.trim(),
    serviceType: dto.serviceType,
    description: cleanOptional(dto.description),
    accountSetupMode: ServiceAccountSetupMode.EXISTING,
    ...toServiceAccountColumns(dto.serviceType, accountId),
    isGeneratedRevenueAccount: false,
  };
}

export function toUpdateServiceMaintenanceData(dto: UpdateServiceMaintenanceDto, serviceType: ServiceMaintenanceType, accountId: bigint) {
  return {
    ...(dto.serviceName !== undefined ? { serviceName: dto.serviceName.trim() } : {}),
    ...(dto.serviceType !== undefined ? { serviceType: dto.serviceType } : {}),
    ...(dto.description !== undefined ? { description: cleanOptional(dto.description) } : {}),
    accountSetupMode: ServiceAccountSetupMode.EXISTING,
    ...toServiceAccountColumns(serviceType, accountId),
    isGeneratedRevenueAccount: false,
    ...(dto.status !== undefined ? { status: dto.status } : {}),
  };
}
