import { assertLocalDatabase } from '../../scripts/assertLocalDatabase';
import { runSeedTask } from '../../scripts/runSeedTask';
import { seedAddressReferences } from './seedAddressReferences';
import { seedMasterDefaultRoles } from './seedMasterDefaultRoles';
import { seedModules } from './seedModules';
import { seedModuleSystems } from './seedModuleSystems';
import { seedSubscriptionPlans } from './seedSubscriptionPlans';
import { seedSuperAdmin } from './seedSuperAdmin';

export async function seedCore() {
  console.log('Seeding Core domain...');
  await seedSuperAdmin();
  await seedAddressReferences();
  await seedModules();
  await seedModuleSystems();
  await seedSubscriptionPlans();
  await seedMasterDefaultRoles();
  console.log('Core domain seed complete.');
}

if (require.main === module) {
  void runSeedTask('Core domain seed', async () => {
    assertLocalDatabase();
    await seedCore();
  });
}
