import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { Injectable } from '@nestjs/common';
import { AccountNature, ChartAccountStatus, DefaultAccountTemplateType, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CollectionTypeOptionQueryDto } from '../dto/collection-type-option-query.dto';
import { buildDefaultAccountOptionWhere } from '../utils/collection-type-data.util';
import { findSelectableRevenueAccounts } from '../utils/collection-type-account.util';

@Injectable()
export class CollectionTypeLookupService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findOptionsForCompanyUser(user: AuthUser, query: CollectionTypeOptionQueryDto) {
    const companyId = await this.ensureOptionAccess(user);

    return {
      options: await this.findDefaultAccountOptions(companyId, query),
    };
  }

  async findCollectionOptionsForCompanyUser(user: AuthUser, query: CollectionTypeOptionQueryDto) {
    const companyId = await this.ensureOptionAccess(user);

    const options = await this.findDefaultAccountOptions(companyId, query, query.includeReceiptTypes ? undefined : DefaultAccountTemplateType.COLLECTION);
    if (!query.includeReceiptTypes) return { options };

    const search = query.search?.trim();
    const services = await this.prisma.serviceMaintenance.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: query.status ?? ChartAccountStatus.ACTIVE,
        serviceType: ServiceMaintenanceType.SALES,
        ...(search
          ? {
              OR: [
                { serviceName: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } },
                { revenueCoa: { accountCode: { contains: search, mode: 'insensitive' } } },
                { revenueCoa: { accountTitle: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: { revenueCoa: true },
      orderBy: [{ serviceName: 'asc' }, { id: 'asc' }],
    });

    return {
      options: [
        ...options,
        ...services.flatMap(({ revenueCoa, ...service }) =>
          revenueCoa
            ? [
                {
                  id: `service:${service.id}`,
                  type: 'SERVICE' as const,
                  defaultAccountName: service.serviceName,
                  description: service.description ?? '',
                  status: service.status,
                  chartAccountId: revenueCoa.id.toString(),
                  accountCode: revenueCoa.accountCode,
                  accountTitle: revenueCoa.accountTitle,
                  accountType: revenueCoa.accountType,
                  accountNature: revenueCoa.accountNature,
                },
              ]
            : [],
        ),
      ],
    };
  }

  async findAccountOptionsForCompanyUser(user: AuthUser, context: { moduleCode: string; label: string }) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, context.moduleCode, PermissionAction.VIEW, `You do not have permission to view ${context.label}.`);

    const accounts = await findSelectableRevenueAccounts(companyId, this.prisma);

    return {
      accounts: accounts.map((account) => ({
        id: account.id.toString(),
        accountNumber: account.accountCode,
        accountName: account.accountTitle,
        accountType: account.accountType,
        statementGroup: 'Income Statement',
        statementSection: account.statementSection ?? 'Revenues',
        normalBalance: account.accountNature === AccountNature.CREDIT ? 'Credit' : 'Debit',
        accountCategory: 'Detail',
        description: account.description ?? account.accountTitle,
        status: account.status === ChartAccountStatus.ACTIVE ? 'Active' : 'Inactive',
      })),
    };
  }

  async findDefaultAccountOptions(companyId: number, query: CollectionTypeOptionQueryDto, type?: DefaultAccountTemplateType) {
    const where = buildDefaultAccountOptionWhere(companyId, query, type);
    const defaultAccounts = await this.prisma.defaultAccount.findMany({
      where,
      select: {
        id: true,
        type: true,
        name: true,
        description: true,
        status: true,
        expenseCoa: {
          select: {
            id: true,
            accountCode: true,
            accountTitle: true,
            accountType: true,
            accountNature: true,
          },
        },
        revenueCoa: {
          select: {
            id: true,
            accountCode: true,
            accountTitle: true,
            accountType: true,
            accountNature: true,
          },
        },
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    });

    return defaultAccounts.map((defaultAccount) => {
      const chartAccount = defaultAccount.type === DefaultAccountTemplateType.EXPENSE ? defaultAccount.expenseCoa : defaultAccount.revenueCoa;

      return {
        id: defaultAccount.id.toString(),
        type: defaultAccount.type,
        defaultAccountName: defaultAccount.name,
        description: defaultAccount.description ?? '',
        status: defaultAccount.status,
        chartAccountId: chartAccount?.id.toString() ?? null,
        accountCode: chartAccount?.accountCode ?? null,
        accountTitle: chartAccount?.accountTitle ?? null,
        accountType: chartAccount?.accountType ?? null,
        accountNature: chartAccount?.accountNature ?? null,
      };
    });
  }

  private async ensureOptionAccess(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return companyId;
  }
}
