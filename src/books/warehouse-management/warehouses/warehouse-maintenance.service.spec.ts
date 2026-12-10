import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { BadRequestException } from '@nestjs/common';
import { WarehouseBranchAvailabilityMode } from '#gr8neo/prisma/books';
import { WarehouseMaintenanceService } from './warehouse-maintenance.service';

describe('WarehouseMaintenanceService branch ownership', () => {
  function createService() {
    const prisma = {
      companyUnit: {
        findMany: jest.fn(),
      },
    };

    return { prisma, service: new WarehouseMaintenanceService(...booksPersistence(prisma)) };
  }

  it('resolves unique active branches owned by the company', async () => {
    const { prisma, service } = createService();
    prisma.companyUnit.findMany.mockResolvedValue([{ id: 101 }, { id: 102 }]);

    await expect(callPrivate(service, 'resolveBranchUnitIds', 11, [101, 102, 101], WarehouseBranchAvailabilityMode.SPECIFIC)).resolves.toEqual([101, 102]);
    expect(prisma.companyUnit.findMany).toHaveBeenCalledWith({
      where: { id: { in: [101, 102] }, companyId: 11, isActive: true },
      select: { id: true },
    });
  });

  it('rejects branches outside the active company catalog', async () => {
    const { prisma, service } = createService();
    prisma.companyUnit.findMany.mockResolvedValue([{ id: 101 }]);

    await expect(callPrivate(service, 'resolveBranchUnitIds', 11, [101, 999], WarehouseBranchAvailabilityMode.SPECIFIC)).rejects.toThrow(BadRequestException);
  });
  it('resolves Core branch-name search IDs before the paginated Books predicate is built', async () => {
    const { prisma, service } = createService();
    prisma.companyUnit.findMany.mockResolvedValue([{ id: 102 }]);
    const where = await callPrivate(service, 'buildListWhere', 11, { search: ' Cebu ', branchUnitId: 102 });
    expect(prisma.companyUnit.findMany).toHaveBeenCalledWith({
      where: { companyId: 11, name: { contains: 'Cebu', mode: 'insensitive' } },
      select: { id: true },
    });
    expect(where).toMatchObject({
      companyId: 11,
      AND: expect.arrayContaining([expect.objectContaining({ OR: expect.arrayContaining([{ branches: { some: { unitId: { in: [102] } } } }]) })]),
    });
  });

  it('batch-enriches branch names in Core database order and retains Books row order', async () => {
    const { prisma, service } = createService();
    prisma.companyUnit.findMany.mockResolvedValue([
      { id: 102, companyId: 11, code: 'CEB', name: 'Cebu' },
      { id: 101, companyId: 11, code: 'MNL', name: 'Manila' },
    ]);
    const rows = [
      {
        id: 9n,
        companyId: 11,
        code: 'WH',
        name: 'Main',
        createdByUserId: null,
        branches: [
          { id: 1n, warehouseId: 9n, unitId: 101 },
          { id: 2n, warehouseId: 9n, unitId: 102 },
        ],
      },
    ];
    const result = await callPrivate(service, 'mapWarehousesWithAuditUsers', rows);
    expect(result).toMatchObject([{ id: '9', branchUnitIds: ['102', '101'], branches: [{ name: 'Cebu' }, { name: 'Manila' }] }]);
    expect(prisma.companyUnit.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.companyUnit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: { in: [11] }, id: { in: [101, 102] } }, orderBy: { name: 'asc' } }),
    );
  });

  it('fails closed when a warehouse branch resolves to another Core company', async () => {
    const { prisma, service } = createService();
    prisma.companyUnit.findMany.mockResolvedValue([{ id: 101, companyId: 99, name: 'Other tenant' }]);
    await expect(
      callPrivate(service, 'mapWarehousesWithAuditUsers', [{ id: 9n, companyId: 11, createdByUserId: null, branches: [{ unitId: 101 }] }]),
    ).rejects.toThrow('Core company');
  });
});

function callPrivate(service: WarehouseMaintenanceService, methodName: string, ...args: unknown[]) {
  return (service as never as Record<string, (...values: unknown[]) => Promise<unknown>>)[methodName](...args);
}
