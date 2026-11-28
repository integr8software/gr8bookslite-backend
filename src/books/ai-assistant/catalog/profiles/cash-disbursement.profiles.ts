import { AiModuleTools } from '../ai-module-profile.types';
import { defineAiModuleProfiles } from './profile.helpers';

const draftTools = [AiModuleTools.EXPLAIN, AiModuleTools.OPEN, AiModuleTools.TRANSACTION_PREPARE] as const;

export const CashDisbursementProfiles = defineAiModuleProfiles([
  {
    moduleCode: 'CV',
    tools: draftTools,
    name: 'Cash Voucher',
    area: 'Cash Disbursement',
    aliases: ['cash vouchers'],
    summary: 'Prepares and tracks supported cash payment voucher transactions.',
  },
  {
    moduleCode: 'DV',
    tools: draftTools,
    name: 'Disbursement Voucher',
    area: 'Cash Disbursement',
    aliases: ['disbursement vouchers', 'payment voucher'],
    summary: 'Prepares and tracks vouchers for supported company disbursements and payments.',
  },
  {
    moduleCode: 'CA',
    tools: draftTools,
    name: 'Cash Advance',
    area: 'Cash Disbursement',
    aliases: ['cash advances', 'employee advance', 'multiple cash advance', 'cash advance multiple', 'cash advance multiple entry'],
    summary: 'Records and tracks cash advances issued for supported company activities, including multiple entries.',
  },
  {
    moduleCode: 'PCV',
    tools: draftTools,
    name: 'Petty Cash Voucher',
    area: 'Cash Disbursement',
    aliases: ['petty cash vouchers', 'petty cash fund', 'petty cash funds'],
    summary: 'Records supported petty cash voucher activity and detail lines.',
  },
  {
    moduleCode: 'PCR',
    tools: draftTools,
    name: 'Petty Cash Replenishment',
    area: 'Cash Disbursement',
    aliases: ['petty cash replenishment', 'replenish petty cash'],
    summary: 'Prepares replenishment of a petty cash fund based on supported fund activity.',
  },
  {
    moduleCode: 'CHKR',
    name: 'Payment / Check Release',
    area: 'Cash Disbursement',
    aliases: ['check releasing', 'payment release', 'check release', 'release check', 'check register', 'checks', 'clear check', 'cancel check'],
    summary:
      'Lists checks issued by Disbursement Vouchers and records their release, clearing or cancellation. A Cash Advance paid by check moves forward only when all its checks are released.',
  },
  {
    moduleCode: 'PRCS',
    name: 'PCF/RF Count Sheet',
    area: 'Cash Disbursement',
    aliases: ['count sheet', 'count sheets', 'pcf count sheet', 'rf count sheet', 'petty cash count sheet', 'revolving fund count sheet'],
    summary: 'Counts petty cash or revolving fund cash by denomination, with unreleased custodian checks and outstanding vouchers.',
  },
  {
    moduleCode: 'RF',
    tools: draftTools,
    name: 'Revolving Fund',
    area: 'Cash Disbursement',
    aliases: ['revolving funds'],
    summary: 'Maintains and tracks revolving fund activity and balances.',
  },
  {
    moduleCode: 'RFR',
    tools: draftTools,
    name: 'Revolving Fund Replenishment',
    area: 'Cash Disbursement',
    aliases: ['revolving fund replenishment', 'replenish revolving fund'],
    summary: 'Prepares replenishment of a revolving fund based on supported fund activity.',
  },
  {
    moduleCode: 'RFP',
    name: 'Request For Payment',
    area: 'Cash Disbursement',
    aliases: ['request for payments', 'payment request'],
    summary: 'Creates and tracks requests for company payment before disbursement processing.',
  },
  {
    moduleCode: 'ATS',
    name: 'Advances To Suppliers',
    area: 'Cash Disbursement',
    aliases: ['advances to supplier', 'supplier advances', 'advance to supplier'],
    summary: 'Records advances paid to suppliers before final billing or settlement.',
  },
  {
    moduleCode: 'RT',
    name: 'Recurring Transactions',
    area: 'Cash Disbursement',
    aliases: ['recurring transaction', 'recurring disbursement'],
    summary: 'Maintains recurring transaction definitions for supported repeat disbursements.',
  },
]);
