import { seedCompanyPaymentTypeMaintenanceDefaults } from '../../src/modules/maintenance/payment-type-maintenance/seed/payment-type-maintenance.seed';
import { prisma } from '../seeds/prismaClient';
import { runSeedTask } from './runSeedTask';

void runSeedTask('Default payment type seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const createdCount = await prisma.$transaction((tx) =>
      seedCompanyPaymentTypeMaintenanceDefaults(tx, company.id),
    );

    console.log(
      `Seeded ${createdCount} default payment type${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`,
    );
  }
});
