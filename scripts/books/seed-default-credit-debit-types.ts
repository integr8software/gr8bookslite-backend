import { seedCreditDebitTypes } from '../../prisma/books/seeds/seedCreditDebitTypes';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Credit & Debit Types defaults seed', seedCreditDebitTypes);
