import { seedCompanyCashAdvanceTypeDefaults } from '../../src/books/financial-setup/cash-advance-types/seed/cash-advance-type.seed';
import { seedCompanyChartAccountDefaults } from '../../src/books/financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyCreditDebitTypesDefaults } from '../../src/books/financial-setup/credit-debit-types/seed/credit-debit-types.seed';
import { seedCompanyCollectionTypes } from '../../src/books/financial-setup/collection-types/seed/collection-types.seed';
import { seedCompanyDisbursementTypes } from '../../src/books/financial-setup/disbursement-types/seed/disbursement-types.seed';
import { seedCompanyDiscountsDefaults } from '../../src/books/financial-setup/discounts/seed/discounts.seed';
import { seedCompanyItemCategoryDefaults } from '../../src/books/item-management/item-category/seed/item-category.seed';
import { seedCompanyItemVariationDefaults } from '../../src/books/item-management/item-variations/seed/item-variations.seed';
import { seedCompanyPaymentMethodsDefaults } from '../../src/books/financial-setup/payment-methods/seed/payment-methods.seed';
import { seedCompanyResponsibilityCenterDefaults } from '../../src/books/financial-setup/responsibility-centers/seed/responsibility-center.seed';
import { seedCompanyServicesDefaults } from '../../src/books/financial-setup/services/seed/services.seed';
import { seedCompanyPaymentTermsDefaults } from '../../src/books/financial-setup/payment-terms/seed/payment-terms.seed';
import { seedCompanyUnitOfMeasurementDefaults } from '../../src/books/item-management/unit-of-measurement/seed/unit-of-measurement.seed';
import { seedCompanyWarehouseMaintenanceDefaults } from '../../src/books/warehouse-management/warehouses/seed/warehouse-maintenance.seed';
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
      await seedCompanyCollectionTypes(tx, company.id);
      await seedCompanyDisbursementTypes(tx, company.id);
      await seedCompanyCashAdvanceTypeDefaults(tx, company.id);
      await seedCompanyDiscountsDefaults(tx, company.id);
      // After the chart: each type links to its default account.
      await seedCompanyCreditDebitTypesDefaults(tx, company.id);
      await seedCompanyItemCategoryDefaults(tx, company.id);
      await seedCompanyItemVariationDefaults(tx, company.id);
      await seedCompanyPaymentMethodsDefaults(tx, company.id);
      await seedCompanyResponsibilityCenterDefaults(tx, company.id);
      await seedCompanyServicesDefaults(tx, company.id);
      await seedCompanyPaymentTermsDefaults(tx, company.id);
      await seedCompanyUnitOfMeasurementDefaults(tx, company.id);
      await seedCompanyWarehouseMaintenanceDefaults(tx, company.id, headOffice?.id);
    });

    console.log(`Completed maintenance defaults for ${company.name} (${company.id}).`);
  }
}

if (require.main === module) {
  void runSeedTask('All maintenance defaults seed', seedAllCompanyMaintenanceDefaults);
}
