import { seedCompanyChartAccountDefaults } from '../../src/books/financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyCollectionTypes } from '../../src/books/financial-setup/collection-types/seed/collection-types.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default collection type seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    await booksPrisma.$transaction(async (tx) => {
      await seedCompanyChartAccountDefaults(tx, company.id);

      return seedCompanyCollectionTypes(tx, company.id);
    });

    console.log(`Seeded default collection types for ${company.name} (${company.id}).`);
  }
});
