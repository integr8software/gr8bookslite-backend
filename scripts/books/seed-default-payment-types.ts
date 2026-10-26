import { seedCompanyPaymentTypeMaintenanceDefaults } from '../../src/books/maintenance/payment-type-maintenance/seed/payment-type-maintenance.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default payment type seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await booksPrisma.$transaction((tx) => seedCompanyPaymentTypeMaintenanceDefaults(tx, company.id));

    console.log(`Seeded ${createdCount} default payment type${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`);
  }
});
