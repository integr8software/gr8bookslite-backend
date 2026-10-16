import { seedCompanyChartAccountDefaults } from '../../src/books/maintenance/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyDiscountMaintenanceDefaults } from '../../src/books/maintenance/discount-maintenance/seed/discount-maintenance.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default discount seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await booksPrisma.$transaction(async (tx) => {
      await seedCompanyChartAccountDefaults(tx, company.id);

      return seedCompanyDiscountMaintenanceDefaults(tx, company.id);
    });

    console.log(
      `Seeded ${createdCount} default discount${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`,
    );
  }
});
