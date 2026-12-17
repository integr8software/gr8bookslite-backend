import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { ChartAccountStatus, Prisma, ServiceAccountSetupMode, ServiceMaintenanceType } from '#gr8neo/prisma/books';

type ServiceMaintenanceWriteClient = BooksSeedTransaction;

export const ServicesSeedRecords = [
  {
    serviceName: 'Service Revenue',
    serviceType: ServiceMaintenanceType.SALES,
    description: 'Default service revenue record used by Services.',
    revenueAccountCode: '4020000001',
  },
] as const;

export async function seedCompanyServicesDefaults(tx: ServiceMaintenanceWriteClient, companyId: number, skip: ReadonlySet<string> = new Set()) {
  let createdCount = 0;

  for (const service of ServicesSeedRecords) {
    if (skip.has(service.serviceName)) continue;
    const chartAccountFindFirstArgs1 = {
      where: {
        companyId,
        accountCode: service.revenueAccountCode,
        status: ChartAccountStatus.ACTIVE,
        deletedAt: null,
        isPostingAccount: true,
      },
      select: {
        id: true,
      },
    } satisfies Prisma.ChartAccountFindFirstArgs;
    const findFirstChartAccount1 = tx.chartAccount.findFirst<typeof chartAccountFindFirstArgs1>;
    const revenueAccount = await findFirstChartAccount1(chartAccountFindFirstArgs1);

    if (!revenueAccount) {
      throw new Error(`Services default ${service.serviceName} references a missing account: ${service.revenueAccountCode}.`);
    }

    const serviceMaintenanceFindUniqueArgs2 = {
      where: {
        companyId_serviceName: {
          companyId,
          serviceName: service.serviceName,
        },
      },
      select: {
        id: true,
      },
    } satisfies Prisma.ServiceMaintenanceFindUniqueArgs;
    const findUniqueServiceMaintenance2 = tx.serviceMaintenance.findUnique<typeof serviceMaintenanceFindUniqueArgs2>;
    const existingService = await findUniqueServiceMaintenance2(serviceMaintenanceFindUniqueArgs2);

    const serviceMaintenanceUpsertArgs3 = {
      where: {
        companyId_serviceName: {
          companyId,
          serviceName: service.serviceName,
        },
      },
      update: {
        serviceType: service.serviceType,
        description: service.description,
        revenueCoaId: revenueAccount.id,
        accountSetupMode: ServiceAccountSetupMode.EXISTING,
        isGeneratedRevenueAccount: false,
        status: ChartAccountStatus.ACTIVE,
        deletedAt: null,
      },
      create: {
        companyId,
        serviceName: service.serviceName,
        serviceType: service.serviceType,
        description: service.description,
        revenueCoaId: revenueAccount.id,
        accountSetupMode: ServiceAccountSetupMode.EXISTING,
        isGeneratedRevenueAccount: false,
        status: ChartAccountStatus.ACTIVE,
        createdByUserId: null,
      },
      select: {
        id: true,
      },
    } satisfies Prisma.ServiceMaintenanceUpsertArgs;
    const upsertServiceMaintenance3 = tx.serviceMaintenance.upsert<typeof serviceMaintenanceUpsertArgs3>;
    await upsertServiceMaintenance3(serviceMaintenanceUpsertArgs3);

    if (!existingService) {
      createdCount += 1;
    }
  }

  return createdCount;
}
