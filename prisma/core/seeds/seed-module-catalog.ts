import { assertLocalDatabase } from '../../scripts/assertLocalDatabase';
import { runSeedTask } from '../../scripts/runSeedTask';
import { seedModules } from './seedModules';
import { seedModuleSystems } from './seedModuleSystems';

if (require.main === module) {
  void runSeedTask('Core module catalog seed', async () => {
    assertLocalDatabase();
    await seedModules();
    await seedModuleSystems();
  });
}
