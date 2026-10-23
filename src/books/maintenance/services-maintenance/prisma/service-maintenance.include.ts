import { Prisma } from '#gr8neo/prisma/books';

export const ServiceMaintenanceInclude = {
  revenueCoa: true,
} satisfies Prisma.ServiceMaintenanceInclude;
