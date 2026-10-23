import type { CompanyUnit } from '#gr8neo/prisma/core';
import { Prisma } from '#gr8neo/prisma/books';
import { WarehouseMaintenanceInclude } from '../prisma/warehouse-maintenance.include';

export type WarehouseMaintenanceWithBranches = Prisma.WarehouseGetPayload<{
  include: typeof WarehouseMaintenanceInclude;
}>;

export type WarehouseMaintenanceWithCoreBranches = Omit<WarehouseMaintenanceWithBranches, 'branches'> & {
  branches: Array<WarehouseMaintenanceWithBranches['branches'][number] & { unit: CompanyUnit }>;
};
