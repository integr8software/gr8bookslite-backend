import { seedCompanyBankAccountDefaults } from '../../src/modules/maintenance/bank-masterfile/seed/bank-masterfile.seed';
import { seedCompanyChartAccountDefaults } from '../../src/modules/maintenance/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyCollectionTypes } from '../../src/modules/maintenance/collection-type/seed/collection-types.seed';
import { seedCompanyDisbursementTypes } from '../../src/modules/maintenance/disbursement-type/seed/disbursement-types.seed';
import { seedCompanyDiscountMaintenanceDefaults } from '../../src/modules/maintenance/discount-maintenance/seed/discount-maintenance.seed';
import { seedCompanyItemCategoryDefaults } from '../../src/modules/maintenance/item-category/seed/item-category.seed';
import { seedCompanyItemVariationDefaults } from '../../src/modules/maintenance/item-variations/seed/item-variations.seed';
import { seedCompanyPaymentTypeMaintenanceDefaults } from '../../src/modules/maintenance/payment-type-maintenance/seed/payment-type-maintenance.seed';
import { seedCompanyResponsibilityCenterDefaults } from '../../src/modules/maintenance/responsibility-center/seed/responsibility-center.seed';
import { seedCompanyServicesMaintenanceDefaults } from '../../src/modules/maintenance/services-maintenance/seed/services-maintenance.seed';
import { seedCompanyTermsMaintenanceDefaults } from '../../src/modules/maintenance/terms-maintenance/seed/terms-maintenance.seed';
import { seedCompanyUnitOfMeasurementDefaults } from '../../src/modules/maintenance/unit-of-measurement/seed/unit-of-measurement.seed';
import { seedCompanyWarehouseMaintenanceDefaults } from '../../src/modules/maintenance/warehouse-maintenance/seed/warehouse-maintenance.seed';
import { prisma } from '../seeds/prismaClient';
import { runSeedTask } from './runSeedTask';

void runSeedTask('All maintenance defaults seed', async () => {
  const companies = await prisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    console.log(`\n--- Seeding maintenance defaults for ${company.name} (${company.id}) ---`);

    await prisma.$transaction(async (tx) => {
      await seedCompanyChartAccountDefaults(tx, company.id);
      await seedCompanyBankAccountDefaults(tx, company.id);
      await seedCompanyCollectionTypes(tx, company.id);
      await seedCompanyDisbursementTypes(tx, company.id);
      await seedCompanyDiscountMaintenanceDefaults(tx, company.id);
      await seedCompanyItemCategoryDefaults(tx, company.id);
      await seedCompanyItemVariationDefaults(tx, company.id);
      await seedCompanyPaymentTypeMaintenanceDefaults(tx, company.id);
      await seedCompanyResponsibilityCenterDefaults(tx, company.id);
      await seedCompanyServicesMaintenanceDefaults(tx, company.id);
      await seedCompanyTermsMaintenanceDefaults(tx, company.id);
      await seedCompanyUnitOfMeasurementDefaults(tx, company.id);
      await seedCompanyWarehouseMaintenanceDefaults(tx, company.id);
    });

    console.log(`Completed maintenance defaults for ${company.name} (${company.id}).`);
  }
});
