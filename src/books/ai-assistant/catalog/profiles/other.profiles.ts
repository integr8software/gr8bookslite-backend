import { defineAiModuleProfiles } from './profile.helpers';

export const OtherProfiles = defineAiModuleProfiles([
  {
    moduleCode: 'DO',
    name: 'Dashboard',
    area: 'Dashboard',
    aliases: ['company dashboard', 'overview dashboard'],
    summary: 'Shows company activity, approvals, and available performance information in one overview.',
  },
  {
    moduleCode: 'FA',
    name: 'Fixed Asset',
    area: 'Other Transactions',
    aliases: ['fixed assets', 'asset records'],
    summary: 'Tracks supported fixed asset records and related activity.',
  },
  {
    moduleCode: 'BBU',
    name: 'Beginning Balance Uploader',
    area: 'Other Transactions',
    aliases: ['beginning balances', 'opening balance uploader', 'upload opening balances'],
    summary: 'Uploads and reviews opening balances used to initialize supported accounting records.',
  },
  {
    moduleCode: 'QG',
    name: 'Query Generator',
    area: 'Other Transactions',
    aliases: ['journal query', 'query report', 'transaction query'],
    summary: 'Filters posted journal entries by date, book, account, and responsibility center for reporting.',
  },
  {
    moduleCode: 'TU',
    name: 'Transaction Uploader',
    area: 'Other Transactions',
    aliases: ['transaction import', 'upload transactions', 'voucher uploader'],
    summary: 'Maps, validates, and uploads supported transaction records from spreadsheets.',
  },
  {
    moduleCode: 'PJM',
    name: 'Projects',
    area: 'Project Maintenance',
    aliases: ['project maintenance', 'projects', 'project master'],
    summary: 'Maintains company projects, codes, and associated project references.',
  },
]);
