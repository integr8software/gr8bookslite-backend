import { Prisma } from '#gr8neo/prisma/books';

export const ServiceMaintenanceInclude = {
  revenueCoa: true,
  expenseCoa: true,
} satisfies Prisma.ServiceMaintenanceInclude;
