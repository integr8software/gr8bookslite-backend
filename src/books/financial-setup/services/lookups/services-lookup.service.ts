import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { Injectable } from '@nestjs/common';
import { ChartAccountLevel, ChartAccountStatus, ChartAccountType, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { GetServiceMaintenanceListQueryDto } from '../dto/get-service-maintenance-list-query.dto';

import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
const ServicesModuleCode = 'SM';

@Injectable()
export class ServicesLookupService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findOptionsForCompanyUser(user: AuthUser, query: Pick<GetServiceMaintenanceListQueryDto, 'search' | 'serviceType'>) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    return {
      services: await this.findOptions({
        companyId,
        search: query.search,
        serviceType: query.serviceType,
      }),
    };
  }

  async findAccountOptionsForCompanyUser(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, ServicesModuleCode, PermissionAction.VIEW, 'You do not have permission to manage service records.');

    return {
      accounts: await this.findAccountOptions({ companyId }),
    };
  }

  async findOptions({ companyId, search, serviceType }: { companyId: number; search?: string; serviceType?: ServiceMaintenanceType }) {
    const normalizedSearch = search?.trim();
    const services = await this.prisma.serviceMaintenance.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: ChartAccountStatus.ACTIVE,
        ...(serviceType ? { serviceType } : {}),
        ...(normalizedSearch ? { serviceName: { contains: normalizedSearch, mode: 'insensitive' } } : {}),
      },
      select: {
        id: true,
        serviceName: true,
        serviceType: true,
        status: true,
        revenueCoa: { select: { accountCode: true, accountTitle: true } },
        expenseCoa: { select: { accountCode: true, accountTitle: true } },
      },
      orderBy: [{ serviceName: 'asc' }, { id: 'asc' }],
    });

    return services.map((service) => ({
      id: service.id.toString(),
      serviceName: service.serviceName,
      name: service.serviceName,
      serviceType: service.serviceType,
      status: service.status,
      revenueAccountCode: service.revenueCoa?.accountCode ?? null,
      revenueAccountTitle: service.revenueCoa?.accountTitle ?? null,
      expenseAccountCode: service.expenseCoa?.accountCode ?? null,
      expenseAccountTitle: service.expenseCoa?.accountTitle ?? null,
    }));
  }

  async findAccountOptions({ companyId }: { companyId: number }) {
    const accounts = await this.prisma.chartAccount.findMany({
      where: {
        companyId,
        accountLevel: ChartAccountLevel.SPECIFIC,
        accountType: { in: [ChartAccountType.REVENUE, ChartAccountType.EXPENSE] },
        status: ChartAccountStatus.ACTIVE,
        deletedAt: null,
        isPostingAccount: true,
      },
      orderBy: [{ accountCode: 'asc' }],
    });

    return accounts.map((account) => ({
      id: account.id.toString(),
      accountNumber: account.accountCode,
      accountTitle: account.accountTitle,
      description: account.description ?? '',
      accountType: account.accountType ?? '',
      accountCategory: account.accountLevel === ChartAccountLevel.SPECIFIC ? 'Detail' : 'Header',
      status: account.status === ChartAccountStatus.ACTIVE ? 'Active' : 'Inactive',
    }));
  }
}
