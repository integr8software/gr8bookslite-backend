import { ConflictException } from '@nestjs/common';
import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { VehicleTypeStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { VehicleTypeService } from './vehicle-type.service';

const admin = { id: 7, companyId: 11, role: AppRole.SUPER_ADMIN, permissions: [] } as never;

function vehicleTypeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1n,
    companyId: 11,
    code: 'VAN',
    name: 'Delivery Van',
    description: null,
    status: VehicleTypeStatus.ACTIVE,
    createdByUserId: 7,
    updatedByUserId: null,
    deletedAt: null,
    createdAt: new Date('2026-11-20T00:00:00Z'),
    updatedAt: null,
    ...overrides,
  };
}

function createService() {
  const prisma = {
    vehicleType: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    user: { findMany: jest.fn().mockResolvedValue([]) },
  };

  return { prisma, service: new VehicleTypeService(...booksPersistence(prisma)) };
}

describe('VehicleTypeService', () => {
  it('creates a vehicle type with trimmed, uppercased code', async () => {
    const { prisma, service } = createService();
    prisma.vehicleType.findFirst.mockResolvedValue(null);
    prisma.vehicleType.create.mockResolvedValue(vehicleTypeRow());

    const result = await service.create(admin, { code: ' van ', name: '  Delivery   Van ', description: '  ' });

    expect(prisma.vehicleType.create).toHaveBeenCalledWith({
      data: {
        companyId: 11,
        code: 'VAN',
        name: 'Delivery Van',
        description: null,
        status: VehicleTypeStatus.ACTIVE,
        createdByUserId: 7,
      },
    });
    expect(result.vehicleType).toEqual(expect.objectContaining({ id: '1', code: 'VAN', name: 'Delivery Van', description: '' }));
  });

  it('rejects a duplicate code within the company', async () => {
    const { prisma, service } = createService();
    prisma.vehicleType.findFirst.mockResolvedValue({ code: 'VAN', name: 'Other Van' });

    await expect(service.create(admin, { code: 'van', name: 'New Van' })).rejects.toThrow(new ConflictException('Vehicle type code VAN already exists.'));
    expect(prisma.vehicleType.create).not.toHaveBeenCalled();
  });

  it('rejects a duplicate name within the company', async () => {
    const { prisma, service } = createService();
    prisma.vehicleType.findFirst.mockResolvedValue({ code: 'DV', name: 'Delivery Van' });

    await expect(service.create(admin, { code: 'VAN2', name: 'delivery van' })).rejects.toThrow(ConflictException);
  });

  it('excludes the current record from the duplicate check on update', async () => {
    const { prisma, service } = createService();
    prisma.vehicleType.findFirst.mockResolvedValueOnce(vehicleTypeRow()).mockResolvedValueOnce(null);
    prisma.vehicleType.update.mockResolvedValue(vehicleTypeRow({ name: 'City Van', updatedByUserId: 7 }));

    await service.update(admin, '1', { name: 'City Van' });

    expect(prisma.vehicleType.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: 11, id: { not: 1n } }) }),
    );
    expect(prisma.vehicleType.update).toHaveBeenCalledWith({
      where: { id: 1n },
      data: { code: 'VAN', name: 'City Van', updatedByUserId: 7 },
    });
  });

  it('deactivates a vehicle type', async () => {
    const { prisma, service } = createService();
    prisma.vehicleType.findFirst.mockResolvedValue(vehicleTypeRow());
    prisma.vehicleType.update.mockResolvedValue(vehicleTypeRow({ status: VehicleTypeStatus.INACTIVE }));

    const result = await service.updateStatus(admin, '1', { status: VehicleTypeStatus.INACTIVE });

    expect(prisma.vehicleType.update).toHaveBeenCalledWith({ where: { id: 1n }, data: { status: VehicleTypeStatus.INACTIVE, updatedByUserId: 7 } });
    expect(result.message).toBe('Vehicle type deactivated successfully.');
  });

  it('returns only active options scoped to the company', async () => {
    const { prisma, service } = createService();
    prisma.vehicleType.findMany.mockResolvedValue([{ id: 2n, code: 'TRK', name: 'Truck' }]);

    const result = await service.findOptions(admin);

    expect(prisma.vehicleType.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 11, deletedAt: null, status: VehicleTypeStatus.ACTIVE } }),
    );
    expect(result).toEqual({ vehicleTypes: [{ id: '2', code: 'TRK', name: 'Truck' }] });
  });

  it('lists vehicle types with statistics and permissions', async () => {
    const { prisma, service } = createService();
    prisma.vehicleType.findMany.mockResolvedValue([vehicleTypeRow()]);
    prisma.vehicleType.count.mockResolvedValue(1);
    prisma.vehicleType.groupBy.mockResolvedValue([
      { status: VehicleTypeStatus.ACTIVE, _count: { _all: 2 } },
      { status: VehicleTypeStatus.INACTIVE, _count: { _all: 1 } },
    ]);

    const result = await service.findAll(admin, { search: 'van' });

    expect(result.statistics).toEqual({ totalVehicleTypes: 3, activeVehicleTypes: 2, inactiveVehicleTypes: 1 });
    expect(result.permissions.canCreate).toBe(true);
    expect(prisma.vehicleType.findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: [{ code: 'asc' }, { id: 'asc' }] }));
  });
});
