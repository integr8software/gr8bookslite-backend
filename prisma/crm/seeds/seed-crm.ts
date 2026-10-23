import { assertLocalDatabase } from '../../scripts/assertLocalDatabase';
import { runSeedTask } from '../../scripts/runSeedTask';

export async function seedCrm() {
  await Promise.resolve();
  console.log('CRM domain has no seeders defined yet.');
}

if (require.main === module) {
  void runSeedTask('CRM domain seed', async () => {
    assertLocalDatabase();
    await seedCrm();
  });
}
