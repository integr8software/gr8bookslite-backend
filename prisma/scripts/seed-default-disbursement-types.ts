import { seedCompanyChartAccountDefaults } from '../../src/modules/maintenance/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyDisbursementTypes } from '../../src/modules/maintenance/disbursement-type/seed/disbursement-types.seed';
import { prisma } from '../seeds/prismaClient';
import { runSeedTask } from './runSeedTask';

void runSeedTask('Default disbursement type seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    await prisma.$transaction(async (tx) => {
      await seedCompanyChartAccountDefaults(tx, company.id);

      return seedCompanyDisbursementTypes(tx, company.id);
    });

    console.log(
      `Seeded default disbursement types for ${company.name} (${company.id}).`,
    );
  }
});
