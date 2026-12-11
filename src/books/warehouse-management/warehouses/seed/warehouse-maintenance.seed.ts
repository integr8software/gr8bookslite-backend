import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { Prisma, WarehouseBranchAvailabilityMode, WarehouseStatus } from '#gr8neo/prisma/books';

type WarehouseWriteClient = BooksSeedTransaction;

export const WarehouseMaintenanceSeedRecords = [
  {
    code: 'WH-000001',
    name: 'Main Warehouse',
    description: 'Primary company warehouse.',
  },
] as const;

export async function seedCompanyWarehouseMaintenanceDefaults(tx: WarehouseWriteClient, companyId: number, coreHeadOfficeId?: number | null) {
  let headOffice: { id: number } | null = coreHeadOfficeId ? { id: coreHeadOfficeId } : null;
  if (coreHeadOfficeId === undefined) {
    if (!('companyUnit' in tx)) throw new Error('A Core head office lookup is required for Books warehouse provisioning.');
    headOffice = await (tx as any).companyUnit.findFirst({
      where: { companyId, type: CompanyUnitType.HEAD_OFFICE, isActive: true },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
  }

  const warehouseFindFirstArgs1 = {
    where: {
      companyId,
      deletedAt: null,
      OR: [
        ...WarehouseMaintenanceSeedRecords.map((warehouse) => ({
          code: warehouse.code,
        })),
        ...WarehouseMaintenanceSeedRecords.map((warehouse) => ({
          name: warehouse.name,
        })),
      ],
    },
    select: { id: true },
  } satisfies Prisma.WarehouseFindFirstArgs;
  const findFirstWarehouse1 = tx.warehouse.findFirst<typeof warehouseFindFirstArgs1>;
  const existingWarehouse = await findFirstWarehouse1(warehouseFindFirstArgs1);

  let warehouse = existingWarehouse;
  if (!warehouse) {
    const args = {
      data: {
        companyId,
        code: WarehouseMaintenanceSeedRecords[0].code,
        name: WarehouseMaintenanceSeedRecords[0].name,
        description: WarehouseMaintenanceSeedRecords[0].description,
        status: WarehouseStatus.ACTIVE,
        branchAvailabilityMode: WarehouseBranchAvailabilityMode.ALL,
        createdByUserId: null,
      },
      select: { id: true },
    } satisfies Prisma.WarehouseCreateArgs;
    const create = tx.warehouse.create<typeof args>;
    warehouse = await create(args);
  }

  if (headOffice) {
    const warehouseBranchUpsertArgs2 = {
      where: {
        warehouseId_unitId: {
          warehouseId: warehouse.id,
          unitId: headOffice.id,
        },
      },
      update: {},
      create: {
        warehouseId: warehouse.id,
        unitId: headOffice.id,
      },
    } satisfies Prisma.WarehouseBranchUpsertArgs;
    const upsertWarehouseBranch2 = tx.warehouseBranch.upsert<typeof warehouseBranchUpsertArgs2>;
    await upsertWarehouseBranch2(warehouseBranchUpsertArgs2);
  }

  return existingWarehouse ? 0 : 1;
}
