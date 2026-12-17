import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, ChartAccountType, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import type { ServicesPrismaClient } from '../types/service-maintenance.type';

export async function findSelectableServiceAccountOrThrow(companyId: number, coaId: string, serviceType: ServiceMaintenanceType, tx: ServicesPrismaClient) {
  const parsedId = parsePositiveBigIntId(coaId);
  const account = await tx.chartAccount.findFirst({
    where: {
      id: parsedId,
      companyId,
      status: ChartAccountStatus.ACTIVE,
      deletedAt: null,
      isPostingAccount: true,
    },
  });

  if (!account) {
    throw new BadRequestException('Selected account must be an active posting account.');
  }

  // Sales services post to a Revenue account, purchase services to an Expense account (decision 2026-12-14).
  // No Service Revenues tag check: own charts of accounts may not carry system tags.
  if (serviceType === ServiceMaintenanceType.PURCHASES && account.accountType !== ChartAccountType.EXPENSE) {
    throw new BadRequestException('Selected account for purchase of service must be an active posting expense account.');
  }
  if (serviceType === ServiceMaintenanceType.SALES && account.accountType !== ChartAccountType.REVENUE) {
    throw new BadRequestException('Selected account for sale of service must be an active posting revenue account.');
  }

  return account;
}
