import { assertLocalDatabase } from '../../scripts/assertLocalDatabase';
import { runSeedTask } from '../../scripts/runSeedTask';

export async function seedPayroll() {
  await Promise.resolve();
  console.log('Payroll domain has no seeders defined yet.');
}

if (require.main === module) {
  void runSeedTask('Payroll domain seed', async () => {
    assertLocalDatabase();
    await seedPayroll();
  });
}
