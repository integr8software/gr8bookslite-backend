import { seedCompanyUnitOfMeasurementDefaults } from '../../src/modules/maintenance/unit-of-measurement/seed/unit-of-measurement.seed';
import { prisma } from '../seeds/prismaClient';
import { runSeedTask } from './runSeedTask';

void runSeedTask('Default unit of measurement seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await prisma.$transaction((tx) =>
      seedCompanyUnitOfMeasurementDefaults(tx, company.id),
    );

    console.log(
      `Seeded ${createdCount} default unit${createdCount === 1 ? '' : 's'} of measurement for ${company.name} (${company.id}).`,
    );
  }
});
