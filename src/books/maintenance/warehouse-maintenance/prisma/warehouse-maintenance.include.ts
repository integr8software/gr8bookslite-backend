import { Prisma } from '#gr8neo/prisma/books';

export const WarehouseMaintenanceInclude = { branches: { orderBy: { id: 'asc' } } } satisfies Prisma.WarehouseInclude;
