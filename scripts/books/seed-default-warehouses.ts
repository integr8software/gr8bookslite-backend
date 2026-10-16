import { seedCompanyWarehouseMaintenanceDefaults } from '../../src/books/maintenance/warehouse-maintenance/seed/warehouse-maintenance.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Default warehouse seed', async () => {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    const headOffice = await corePrisma.companyUnit.findFirst({
      where: { companyId: company.id, type: 'HEAD_OFFICE', isActive: true },
      select: { id: true },
    });

    const createdCount = await booksPrisma.$transaction((tx) =>
      seedCompanyWarehouseMaintenanceDefaults(tx, company.id, headOffice?.id),
    );

    console.log(
      `Seeded ${createdCount} default warehouse${createdCount === 1 ? '' : 's'} for ${company.name} (${company.id}).`,
    );
  }
});
