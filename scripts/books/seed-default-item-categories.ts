import { seedCompanyChartAccountDefaults } from '../../src/books/financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyItemCategoryDefaults } from '../../src/books/item-management/item-category/seed/item-category.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default item category seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await booksPrisma.$transaction(async (tx) => {
      await seedCompanyChartAccountDefaults(tx, company.id);

      return seedCompanyItemCategoryDefaults(tx, company.id);
    });

    console.log(`Seeded ${createdCount} default item categor${createdCount === 1 ? 'y' : 'ies'} for ${company.name} (${company.id}).`);
  }
});
