import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { ChartAccountStatus, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { ServicesMaintenanceService } from './services-maintenance.service';

describe('ServicesMaintenanceService service options', () => {
  function createService() {
    const prisma = {
      serviceMaintenance: {
        findMany: jest.fn(),
      },
    };

    return { prisma, service: new ServicesMaintenanceService(...booksPersistence(prisma)) };
  }

  it('returns active services using the backend service name', async () => {
    const { prisma, service } = createService();
    prisma.serviceMaintenance.findMany.mockResolvedValue([
      {
        id: 18n,
        serviceName: 'Equipment Installation',
        serviceType: ServiceMaintenanceType.SALES,
        status: ChartAccountStatus.ACTIVE,
        revenueCoa: { accountCode: '4020000001', accountTitle: 'Service Revenue' },
      },
    ]);

    const result = await service.findOptions({ companyId: 11, role: AppRole.SUPER_ADMIN } as never, { search: ' installation ' });

    expect(prisma.serviceMaintenance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: 11,
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          serviceName: { contains: 'installation', mode: 'insensitive' },
        },
      }),
    );
    expect(result).toEqual({
      services: [
        {
          id: '18',
          serviceName: 'Equipment Installation',
          name: 'Equipment Installation',
          serviceType: ServiceMaintenanceType.SALES,
          status: ChartAccountStatus.ACTIVE,
          revenueAccountCode: '4020000001',
          revenueAccountTitle: 'Service Revenue',
        },
      ],
    });
  });
});
