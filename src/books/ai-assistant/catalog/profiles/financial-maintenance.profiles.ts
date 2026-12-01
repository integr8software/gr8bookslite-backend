import { AiModuleTools } from '../ai-module-profile.types';
import { defineAiModuleProfiles } from './profile.helpers';

export const FinancialMaintenanceProfiles = defineAiModuleProfiles([
  {
    moduleCode: 'COA',
    name: 'Chart of Accounts',
    area: 'Financial Maintenance',
    aliases: ['charts of accounts', 'COA', 'account codes', 'accounts list'],
    summary: 'Maintains the account codes and names used for accounting entries and financial reporting.',
  },
  {
    moduleCode: 'DTM',
    name: 'Disbursement Type Maintenance',
    area: 'Financial Maintenance',
    aliases: ['disbursement type', 'expense type', 'expense defaults', 'account defaults'],
    summary: 'Maintains reusable disbursement type account templates used by disbursement workflows.',
  },
  {
    moduleCode: 'CATM',
    name: 'Cash Advance Type Maintenance',
    area: 'Financial Maintenance',
    aliases: ['cash advance type', 'cash advance types', 'cash advance type setup'],
    summary: 'Maintains company cash advance types and their advance account and default settings.',
  },
  {
    moduleCode: 'FUND',
    name: 'Fund Maintenance',
    area: 'Financial Maintenance',
    aliases: ['funds', 'fund maintenance', 'revolving fund account', 'fund custodian', 'fund master'],
    summary:
      'Maintains each petty cash or revolving fund with its one accountable employee custodian, responsibility center and fund account. A new fund waits for funding before use.',
  },
  {
    moduleCode: 'FOPN',
    name: 'Fund Opening',
    area: 'Financial Maintenance',
    aliases: ['fund opening', 'existing fund', 'opening balance', 'fund opening approval'],
    summary:
      'Approves the opening position of a petty cash or revolving fund that already operated before setup: actual cash plus outstanding historical vouchers equal the authorized allocation. Approval activates the fund without a payment or journal.',
  },
  {
    moduleCode: 'CTM',
    name: 'Collection Type Maintenance',
    area: 'Financial Maintenance',
    aliases: ['collection type', 'collection defaults', 'receipt defaults'],
    summary: 'Maintains reusable collection type account templates used by collection workflows.',
  },
  {
    moduleCode: 'BM',
    name: 'Bank Masterfile',
    area: 'Financial Maintenance',
    aliases: ['bank master', 'bank accounts'],
    summary: 'Maintains company bank records and their related accounting setup.',
  },
  {
    moduleCode: 'SM',
    name: 'Services Maintenance',
    area: 'Financial Maintenance',
    aliases: ['service maintenance', 'services setup'],
    summary: 'Maintains services that the company provides and their related accounting setup.',
  },
  {
    moduleCode: 'DSM',
    name: 'Discount Maintenance',
    area: 'Financial Maintenance',
    aliases: ['discount setup', 'discount rules'],
    summary: 'Maintains reusable discount definitions for supported sales and purchasing workflows.',
  },
  {
    moduleCode: 'CDM',
    name: 'Credit & Debit Maintenance',
    area: 'Financial Maintenance',
    aliases: ['credit debit maintenance', 'memo types', 'memo reasons', 'credit debit setup'],
    summary: 'Maintains credit and debit memo types, categories, and accounting defaults.',
  },
  {
    moduleCode: 'TM',
    name: 'Terms Maintenance',
    area: 'Financial Maintenance',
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
    name: 'Payment Type',
    area: 'Financial Maintenance',
    aliases: ['payment types', 'payment method setup'],
    summary: 'Maintains payment methods and classifications used by supported payment workflows.',
  },
  {
    moduleCode: 'RC',
    name: 'Responsibility Center',
    area: 'Financial Maintenance',
    aliases: ['responsibility centers', 'accountability center'],
    summary: 'Maintains responsibility centers used to organize accountability and financial reporting.',
  },
]);
