import { Prisma } from '#gr8neo/prisma/books';

export const WarehouseAccessInclude = { warehouse: { select: { id: true, code: true, name: true } } } satisfies Prisma.WarehouseAccessInclude;
