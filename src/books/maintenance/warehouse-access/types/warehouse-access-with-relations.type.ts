import { Prisma } from '#gr8neo/prisma/books';
import { WarehouseAccessInclude } from '../prisma/warehouse-access.include';

export type WarehouseAccessWithRelations = Prisma.WarehouseAccessGetPayload<{
  include: typeof WarehouseAccessInclude;
}>;

export type WarehouseAccessWithUser = WarehouseAccessWithRelations & { user: { id: number; name: string; email: string } };
