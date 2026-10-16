import { seedCompanyChartAccountDefaults } from '../../src/books/maintenance/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyServicesMaintenanceDefaults } from '../../src/books/maintenance/services-maintenance/seed/services-maintenance.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default services seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await booksPrisma.$transaction(async (tx) => {
      await seedCompanyChartAccountDefaults(tx, company.id);

      return seedCompanyServicesMaintenanceDefaults(tx, company.id);
    });

    console.log(
      `Seeded ${createdCount} default service${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`,
    );
  }
});
