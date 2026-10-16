import { seedCompanyTermsMaintenanceDefaults } from '../../src/books/maintenance/terms-maintenance/seed/terms-maintenance.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default terms seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await booksPrisma.$transaction((tx) =>
      seedCompanyTermsMaintenanceDefaults(tx, company.id),
    );

    console.log(
      `Seeded ${createdCount} default term${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`,
    );
  }
});
