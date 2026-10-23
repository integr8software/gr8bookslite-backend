import { seedAddressReferences } from '../../prisma/core/seeds/seedAddressReferences';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Address reference seed', async () => {
  await seedAddressReferences();
});
