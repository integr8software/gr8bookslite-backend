import { seedCompanyChartAccountDefaults } from '../../src/books/financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyDisbursementTypes } from '../../src/books/financial-setup/disbursement-types/seed/disbursement-types.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default disbursement type seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    await booksPrisma.$transaction(async (tx) => {
      await seedCompanyChartAccountDefaults(tx, company.id);

      return seedCompanyDisbursementTypes(tx, company.id);
    });

    console.log(`Seeded default disbursement types for ${company.name} (${company.id}).`);
  }
});
