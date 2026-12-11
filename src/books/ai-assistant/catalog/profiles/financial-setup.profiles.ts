import { AiModuleTools } from '../ai-module-profile.types';
import { defineAiModuleProfiles } from './profile.helpers';

export const FinancialSetupProfiles = defineAiModuleProfiles([
  {
    moduleCode: 'COA',
    name: 'Chart of Accounts',
    area: 'Financial Setup',
    aliases: ['charts of accounts', 'COA', 'account codes', 'accounts list'],
    summary: 'Maintains the account codes and names used for accounting entries and financial reporting.',
  },
  {
    moduleCode: 'DTM',
    name: 'Disbursement Types',
    area: 'Financial Setup',
    aliases: ['disbursement type', 'expense type', 'expense defaults', 'account defaults'],
    summary: 'Maintains reusable disbursement type account templates used by disbursement workflows.',
  },
  {
    moduleCode: 'CATM',
    name: 'Cash Advance Types',
    area: 'Financial Setup',
    aliases: ['cash advance type', 'cash advance types', 'cash advance type setup'],
    summary: 'Maintains company cash advance types and their advance account and default settings.',
  },
  {
    moduleCode: 'FUND',
    name: 'Funds',
    area: 'Financial Setup',
    aliases: ['funds', 'fund maintenance', 'revolving fund account', 'fund custodian', 'fund master', 'fund opening', 'existing fund', 'opening balance'],
    summary:
      'Maintains each petty cash or revolving fund with its one accountable employee custodian, responsibility center and fund account. A new fund waits for funding before use. A fund that already operated before setup records an approved opening instead: actual cash plus outstanding historical vouchers equal the authorized allocation.',
  },
  {
    moduleCode: 'CTM',
    name: 'Collection Types',
    area: 'Financial Setup',
    aliases: ['collection type', 'collection defaults', 'receipt defaults'],
    summary: 'Maintains reusable collection type account templates used by collection workflows.',
  },
  {
    moduleCode: 'BM',
    name: 'Bank Accounts',
    area: 'Financial Setup',
    aliases: ['bank master', 'bank accounts'],
    summary: 'Maintains company bank records and their related accounting setup.',
  },
  {
    moduleCode: 'SM',
    name: 'Services',
    area: 'Financial Setup',
    aliases: ['service maintenance', 'services setup'],
    summary: 'Maintains services that the company provides and their related accounting setup.',
  },
  {
    moduleCode: 'DSM',
    name: 'Discounts',
    area: 'Financial Setup',
    aliases: ['discount setup', 'discount rules'],
    summary: 'Maintains reusable discount definitions for supported sales and purchasing workflows.',
  },
  {
    moduleCode: 'CDM',
    name: 'Credit & Debit Types',
    area: 'Financial Setup',
    aliases: ['credit debit maintenance', 'memo types', 'memo reasons', 'credit debit setup'],
    summary: 'Maintains credit and debit memo types, categories, and accounting defaults.',
  },
  {
    moduleCode: 'TM',
    name: 'Payment Terms',
    area: 'Financial Setup',
    aliases: ['payment terms', 'collection terms', 'due terms', 'datemode'],
    knowledgeLevel: 'detailed',
    summary: 'Maintains payment and collection terms, including the date mode, period, and active status.',
    tools: [
      AiModuleTools.EXPLAIN,
      AiModuleTools.OPEN,
      AiModuleTools.TERMS_SEARCH,
      AiModuleTools.TERMS_FILTER,
      AiModuleTools.TERMS_PREPARE,
      AiModuleTools.TERMS_UPDATE_PREVIEW,
    ],
  },
  {
    moduleCode: 'PT',
    name: 'Payment Methods',
    area: 'Financial Setup',
    aliases: ['payment types', 'payment method setup'],
    summary: 'Maintains payment methods and classifications used by supported payment workflows.',
  },
  {
    moduleCode: 'RC',
    name: 'Responsibility Centers',
    area: 'Financial Setup',
    aliases: ['responsibility centers', 'accountability center'],
    summary: 'Maintains responsibility centers used to organize accountability and financial reporting.',
  },
]);
