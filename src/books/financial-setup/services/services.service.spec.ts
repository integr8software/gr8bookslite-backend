import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, ChartAccountType, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { ServicesService } from './services.service';

describe('ServicesService account columns', () => {
  const user = { companyId: 11, role: AppRole.SUPER_ADMIN } as never;

  function createService(account: { id: bigint; accountType: ChartAccountType }, current?: Record<string, unknown>) {
    const tx = {
      chartAccount: { findFirst: jest.fn().mockResolvedValue(account) },
      serviceMaintenance: {
        create: jest.fn().mockImplementation(({ data }) => ({ id: 1n, ...data, revenueCoa: null, expenseCoa: null, createdAt: new Date(), updatedAt: null })),
        update: jest
          .fn()
          .mockImplementation(({ data }) => ({ id: 1n, ...current, ...data, revenueCoa: null, expenseCoa: null, createdAt: new Date(), updatedAt: null })),
      },
    };
    const prisma = {
      ...tx,
      serviceMaintenance: {
        ...tx.serviceMaintenance,
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(current ?? null)
          .mockResolvedValue(null),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };

    return { tx, service: new ServicesService(...booksPersistence(prisma)) };
  }

  it('saves a purchase service account in expenseCoaId', async () => {
    const { tx, service } = createService({ id: 300n, accountType: ChartAccountType.EXPENSE });

    await service.create(user, { serviceName: 'Repairs', serviceType: ServiceMaintenanceType.PURCHASES, expenseCoaId: '300' });

    expect(tx.serviceMaintenance.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ revenueCoaId: null, expenseCoaId: 300n }) }),
    );
  });

  it('rejects a purchase service without an expense account', async () => {
    const { service } = createService({ id: 300n, accountType: ChartAccountType.EXPENSE });

    await expect(service.create(user, { serviceName: 'Repairs', serviceType: ServiceMaintenanceType.PURCHASES, revenueCoaId: '300' })).rejects.toThrow(
      new BadRequestException('Select an Account Title.'),
    );
  });

  it('rejects a type change that keeps an account of the old type', async () => {
    const current = {
      id: 1n,
      companyId: 11,
      serviceName: 'Repairs',
      serviceType: ServiceMaintenanceType.SALES,
      revenueCoaId: 100n,
      expenseCoaId: null,
      status: ChartAccountStatus.ACTIVE,
    };
    const { service } = createService({ id: 100n, accountType: ChartAccountType.REVENUE }, current);

    await expect(service.update(user, '1', { serviceType: ServiceMaintenanceType.PURCHASES })).rejects.toThrow(
      new BadRequestException('Selected account for purchase of service must be an active posting expense account.'),
    );
  });
});
