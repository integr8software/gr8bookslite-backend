import { seedSuperAdmin } from '../../prisma/core/seeds/seedSuperAdmin';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Admin bootstrap', async () => {
  await seedSuperAdmin();
});

