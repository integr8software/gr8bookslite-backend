import { seedAddressReferences } from '../core/seeds/seedAddressReferences';
import { seedPartyEntityTypes } from '../books/seeds/seedPartyEntityTypes';
import { seedTaxes } from '../books/seeds/seedTaxes';
import { seedSubscriptionPlans } from '../core/seeds/seedSubscriptionPlans';
import { seedTaxPostingRules } from '../../src/books/tax/seed/tax.seed';
import { booksPrisma } from '../seeds/prismaClient';
import { runSeedTask } from './runSeedTask';

void runSeedTask('Reference seed', async () => {
  await seedAddressReferences();
  await seedPartyEntityTypes();
  await seedTaxes();
  await seedTaxPostingRules(booksPrisma);
  await seedSubscriptionPlans();
});
