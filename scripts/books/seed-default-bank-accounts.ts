import { seedCompanyBankAccountDefaults } from '../../src/books/maintenance/bank-masterfile/seed/bank-masterfile.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default bank account seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await booksPrisma.$transaction((tx) =>
      seedCompanyBankAccountDefaults(tx, company.id),
    );

    console.log(
      `Seeded ${createdCount} default bank account${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`,
    );
  }
});
