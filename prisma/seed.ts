import { assertLocalDatabase } from './scripts/assertLocalDatabase';
import { runSeedTask } from './scripts/runSeedTask';
import { seedCore } from './core/seeds/seed-core';
import { seedBooks } from './books/seeds/seed-books';
import { seedLocalFixtures } from './seeds/seedLocalFixtures';

export async function seedAll() {
  assertLocalDatabase();
  console.log('--- Starting Gr8 Neo Multi-Domain Seed ---');
  await seedCore();
  await seedBooks();
  await seedLocalFixtures();
  console.log('--- Multi-Domain Seed Completed Successfully ---');
}

if (require.main === module) {
  void runSeedTask('Local multi-domain Prisma seed', seedAll);
}
