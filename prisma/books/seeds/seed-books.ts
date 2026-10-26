import { assertLocalDatabase } from '../../scripts/assertLocalDatabase';
import { runSeedTask } from '../../scripts/runSeedTask';
import { booksPrisma } from '../../seeds/prismaClient';
import { seedPartyEntityTypes } from './seedPartyEntityTypes';
import { seedTaxes } from './seedTaxes';
import { seedTaxPostingRules } from '../../../src/books/tax/seed/tax.seed';
import { seedModuleFields } from '../../seeds/seedModuleFields';
import { seedCreditDebitMaintenance } from './seedCreditDebitMaintenance';
import { seedAllCompanyMaintenanceDefaults } from '../../../scripts/books/seed-default-maintenance';

export async function seedBooks() {
  console.log('Seeding Books domain...');
  await seedPartyEntityTypes();
  await seedTaxes();
  await seedTaxPostingRules(booksPrisma);
  await seedModuleFields();
  await seedCreditDebitMaintenance();
  await seedAllCompanyMaintenanceDefaults();
  console.log('Books domain seed complete.');
}

if (require.main === module) {
  void runSeedTask('Books domain seed', async () => {
    assertLocalDatabase();
    await seedBooks();
  });
}
