import { seedCreditDebitMaintenance } from '../../prisma/books/seeds/seedCreditDebitMaintenance';
import { runSeedTask } from '../../prisma/scripts/runSeedTask';

void runSeedTask('Credit & Debit Maintenance defaults seed', seedCreditDebitMaintenance);
