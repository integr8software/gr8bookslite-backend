import { seedCreditDebitMaintenance } from '../seeds/seedCreditDebitMaintenance';
import { runSeedTask } from './runSeedTask';

void runSeedTask('Credit & Debit Maintenance defaults seed', seedCreditDebitMaintenance);
