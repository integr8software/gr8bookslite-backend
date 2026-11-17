import { seedCompanyBankAccountDefaults } from '../../src/books/maintenance/bank-masterfile/seed/bank-masterfile.seed';
import { seedCompanyCashAdvanceTypeDefaults } from '../../src/books/maintenance/cash-advance-type/seed/cash-advance-type.seed';
import { seedCompanyChartAccountDefaults } from '../../src/books/maintenance/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyCollectionTypes } from '../../src/books/maintenance/collection-type/seed/collection-types.seed';
import { seedCompanyDisbursementTypes } from '../../src/books/maintenance/disbursement-type/seed/disbursement-types.seed';
import { seedCompanyDiscountMaintenanceDefaults } from '../../src/books/maintenance/discount-maintenance/seed/discount-maintenance.seed';
import { seedCompanyItemCategoryDefaults } from '../../src/books/maintenance/item-category/seed/item-category.seed';
import { seedCompanyItemVariationDefaults } from '../../src/books/maintenance/item-variations/seed/item-variations.seed';
import { seedCompanyPaymentTypeMaintenanceDefaults } from '../../src/books/maintenance/payment-type-maintenance/seed/payment-type-maintenance.seed';
import { seedCompanyResponsibilityCenterDefaults } from '../../src/books/maintenance/responsibility-center/seed/responsibility-center.seed';
import { seedCompanyServicesMaintenanceDefaults } from '../../src/books/maintenance/services-maintenance/seed/services-maintenance.seed';
import { seedCompanyTermsMaintenanceDefaults } from '../../src/books/maintenance/terms-maintenance/seed/terms-maintenance.seed';
import { seedCompanyUnitOfMeasurementDefaults } from '../../src/books/maintenance/unit-of-measurement/seed/unit-of-measurement.seed';
import { seedCompanyWarehouseMaintenanceDefaults } from '../../src/books/maintenance/warehouse-maintenance/seed/warehouse-maintenance.seed';
import { corePrisma, booksPrisma } from '../../prisma/seeds/prismaClient';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

export async function seedAllCompanyMaintenanceDefaults() {
  const companies = await corePrisma.company.findMany({
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });

  for (const company of companies) {
    console.log(`\n--- Seeding maintenance defaults for ${company.name} (${company.id}) ---`);

    const headOffice = await corePrisma.companyUnit.findFirst({
      where: { companyId: company.id, type: 'HEAD_OFFICE', isActive: true },
      select: { id: true },
    });

    await booksPrisma.$transaction(async (tx) => {
      await seedCompanyChartAccountDefaults(tx, company.id);
      await seedCompanyCashAdvanceTypeDefaults(tx, company.id);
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
      await seedCompanyWarehouseMaintenanceDefaults(tx, company.id, headOffice?.id);
    });

    console.log(`Completed maintenance defaults for ${company.name} (${company.id}).`);
  }
}

if (require.main === module) {
  void runSeedTask('All maintenance defaults seed', seedAllCompanyMaintenanceDefaults);
}
