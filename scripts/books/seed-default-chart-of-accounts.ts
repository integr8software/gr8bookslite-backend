import { seedCompanyChartAccountDefaults } from '../../src/books/financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default chart of accounts seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    await booksPrisma.$transaction((tx) => seedCompanyChartAccountDefaults(tx, company.id));

    console.log(`Seeded default chart of accounts for ${company.name} (${company.id}).`);
  }
});
