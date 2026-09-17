import { seedCompanyWarehouseMaintenanceDefaults } from '../../src/modules/maintenance/warehouse-maintenance/seed/warehouse-maintenance.seed';
import { prisma } from '../seeds/prismaClient';
import { runSeedTask } from './runSeedTask';

void runSeedTask('Default warehouse seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await prisma.$transaction((tx) =>
      seedCompanyWarehouseMaintenanceDefaults(tx, company.id),
    );

    console.log(
      `Seeded ${createdCount} default warehouse${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`,
    );
  }
});
