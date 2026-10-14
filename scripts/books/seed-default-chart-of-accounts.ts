import { seedCompanyChartAccountDefaults } from '../../src/books/maintenance/chart-of-accounts/seed/chart-of-accounts.seed';
import { prisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default chart of accounts seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    await prisma.$transaction((tx) => seedCompanyChartAccountDefaults(tx, company.id));

    console.log(`Seeded default chart of accounts for ${company.name} (${company.id}).`);
  }
});
