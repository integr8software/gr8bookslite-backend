import { AiModuleTools } from '../ai-module-profile.types';
import { defineAiModuleProfiles } from './profile.helpers';

export const GeneralJournalProfiles = defineAiModuleProfiles([
  {
    moduleCode: 'JV',
    tools: [AiModuleTools.EXPLAIN, AiModuleTools.OPEN, AiModuleTools.TRANSACTION_PREPARE],
    name: 'Journal Voucher',
    area: 'General Journal',
    aliases: ['journal vouchers', 'manual journal entry'],
    summary: 'Records supported manual journal entries and accounting adjustments.',
  },
]);
