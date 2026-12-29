import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { Injectable } from '@nestjs/common';
import { AccountNature, ChartAccountStatus, ChartAccountType, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CollectionTypeOptionQueryDto } from '../dto/collection-type-option-query.dto';
import { buildCollectionTypeOptionWhere, buildReceiptDisbursementTypeOptionWhere } from '../utils/collection-type-data.util';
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

  async findCollectionOptionsForCompanyUser(user: AuthUser, query: CollectionTypeOptionQueryDto) {
    const companyId = await this.ensureOptionAccess(user);

    const options = await this.findCollectionTypeOptions(companyId, query);
    if (!query.includeReceiptTypes) return { options };

    const disbursementOptions = await this.findReceiptDisbursementTypeOptions(companyId, query);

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
        ...disbursementOptions,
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
        accountTitle: account.accountTitle,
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

  async findCollectionTypeOptions(companyId: number, query: CollectionTypeOptionQueryDto) {
    const collectionTypes = await this.prisma.collectionType.findMany({
      where: buildCollectionTypeOptionWhere(companyId, query),
      select: { id: true, name: true, description: true, status: true, revenueCoa: { select: OptionAccountSelect } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });

    return collectionTypes.map(({ revenueCoa, ...collectionType }) => mapOption(collectionType.id.toString(), 'COLLECTION', collectionType, revenueCoa));
  }

  private async findReceiptDisbursementTypeOptions(companyId: number, query: CollectionTypeOptionQueryDto) {
    const disbursementTypes = await this.prisma.disbursementType.findMany({
      where: buildReceiptDisbursementTypeOptionWhere(companyId, query),
      select: { id: true, name: true, description: true, status: true, expenseCoa: { select: OptionAccountSelect } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });

    return disbursementTypes.map(({ expenseCoa, ...disbursementType }) =>
      mapOption(`disbursement:${disbursementType.id}`, 'EXPENSE', disbursementType, expenseCoa),
    );
  }

  private async ensureOptionAccess(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return companyId;
  }
}

const OptionAccountSelect = { id: true, accountCode: true, accountTitle: true, accountType: true, accountNature: true } as const;

function mapOption(
  id: string,
  type: 'EXPENSE' | 'COLLECTION',
  row: { name: string; description: string | null; status: ChartAccountStatus },
  account: { id: bigint; accountCode: string; accountTitle: string; accountType: ChartAccountType | null; accountNature: AccountNature | null } | null,
) {
  return {
    id,
    type,
    defaultAccountName: row.name,
    description: row.description ?? '',
    status: row.status,
    chartAccountId: account?.id.toString() ?? null,
    accountCode: account?.accountCode ?? null,
    accountTitle: account?.accountTitle ?? null,
    accountType: account?.accountType ?? null,
    accountNature: account?.accountNature ?? null,
  };
}
