import { seedCompanyUnitOfMeasurementDefaults } from '../../src/books/maintenance/unit-of-measurement/seed/unit-of-measurement.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default unit of measurement seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await booksPrisma.$transaction((tx) =>
      seedCompanyUnitOfMeasurementDefaults(tx, company.id),
    );

    console.log(
      `Seeded ${createdCount} default unit${createdCount === 1 ? '' : 's'} of measurement for ${company.name} (${company.id}).`,
    );
  }
});
