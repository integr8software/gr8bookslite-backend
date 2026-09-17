import { seedCompanyItemVariationDefaults } from '../../src/modules/maintenance/item-variations/seed/item-variations.seed';
import { prisma } from '../seeds/prismaClient';
import { runSeedTask } from './runSeedTask';

void runSeedTask('Default item variation seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await prisma.$transaction((tx) =>
      seedCompanyItemVariationDefaults(tx, company.id),
    );

    console.log(
      `Seeded ${createdCount} default item variation${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`,
    );
  }
});
