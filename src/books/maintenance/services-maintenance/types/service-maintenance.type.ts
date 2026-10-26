import { Prisma } from '#gr8neo/prisma/books';
import { ServiceMaintenanceInclude } from '../prisma/service-maintenance.include';

export type ServiceMaintenancePayload = Prisma.ServiceMaintenanceGetPayload<{
  include: typeof ServiceMaintenanceInclude;
}>;

export type ServicesMaintenancePrismaClient = Prisma.TransactionClient;
