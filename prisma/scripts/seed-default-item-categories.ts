import { seedCompanyChartAccountDefaults } from '../../src/modules/maintenance/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyItemCategoryDefaults } from '../../src/modules/maintenance/item-category/seed/item-category.seed';
import { prisma } from '../seeds/prismaClient';
import { runSeedTask } from './runSeedTask';

void runSeedTask('Default item category seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await prisma.$transaction(async (tx) => {
      await seedCompanyChartAccountDefaults(tx, company.id);

      return seedCompanyItemCategoryDefaults(tx, company.id);
    });

    console.log(
      `Seeded ${createdCount} default item categor${createdCount === 1 ? 'y' : 'ies'} for ${company.name} (${company.id}).`,
    );
  }
});
