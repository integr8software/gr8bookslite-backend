import { seedCompanyTermsMaintenanceDefaults } from '../../src/modules/maintenance/terms-maintenance/seed/terms-maintenance.seed';
import { prisma } from '../seeds/prismaClient';
import { runSeedTask } from './runSeedTask';

void runSeedTask('Default terms seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await prisma.$transaction((tx) =>
      seedCompanyTermsMaintenanceDefaults(tx, company.id),
    );

    console.log(
      `Seeded ${createdCount} default term${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`,
    );
  }
});
