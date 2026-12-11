import { seedCompanyItemVariationDefaults } from '../../src/books/item-management/item-variations/seed/item-variations.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default item variation seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await booksPrisma.$transaction((tx) => seedCompanyItemVariationDefaults(tx, company.id));

    console.log(`Seeded ${createdCount} default item variation${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`);
  }
});
