import { seedCompanyResponsibilityCenterDefaults } from '../../src/books/maintenance/responsibility-center/seed/responsibility-center.seed';
import { prisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default responsibility center seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await prisma.$transaction((tx) => seedCompanyResponsibilityCenterDefaults(tx, company.id));

    console.log(`Seeded ${createdCount} default responsibility center${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`);
  }
});
