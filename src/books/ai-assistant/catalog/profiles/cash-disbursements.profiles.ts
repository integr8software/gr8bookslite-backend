import { AiModuleTools } from '../ai-module-profile.types';
import { defineAiModuleProfiles } from './profile.helpers';

const draftTools = [AiModuleTools.EXPLAIN, AiModuleTools.OPEN, AiModuleTools.TRANSACTION_PREPARE] as const;

export const CashDisbursementProfiles = defineAiModuleProfiles([
  {
    moduleCode: 'CV',
    tools: draftTools,
    name: 'Cash Voucher',
    area: 'Cash Disbursements',
    aliases: ['cash vouchers'],
    summary: 'Prepares and tracks supported cash payment voucher transactions.',
  },
  {
    moduleCode: 'DV',
    tools: draftTools,
    name: 'Disbursement Voucher',
    area: 'Cash Disbursements',
    aliases: ['disbursement vouchers', 'payment voucher'],
    summary: 'Prepares and tracks vouchers for supported company disbursements and payments.',
  },
  {
    moduleCode: 'CA',
    tools: draftTools,
    name: 'Cash Advance',
    area: 'Cash Disbursements',
    aliases: ['cash advances', 'employee advance', 'multiple cash advance', 'cash advance multiple', 'cash advance multiple entry'],
    summary: 'Records and tracks cash advances issued for supported company activities, including multiple entries.',
  },
  {
    moduleCode: 'PCV',
    tools: draftTools,
    name: 'Petty Cash Voucher',
    area: 'Cash Disbursements',
    aliases: ['petty cash vouchers', 'petty cash fund', 'petty cash funds'],
    summary:
      'Records petty cash expenses paid from a fund: the fund sets the custodian, and each line is a supplier expense with VAT/EWT. Once approved and its cash released, a PCV is copied into a Petty Cash Replenishment.',
  },
  {
    moduleCode: 'PCR',
    tools: draftTools,
    name: 'Petty Cash Replenishment',
    area: 'Cash Disbursements',
    aliases: ['petty cash replenishment', 'replenish petty cash'],
    summary:
      'Restores a petty cash fund by copying its released Petty Cash Vouchers. Once approved, it is paid by a Cash Voucher or Disbursement Voucher that copies the PCR; the fund is replenished when that payment is received.',
  },
  {
    moduleCode: 'CCR',
    name: 'Cash and Check Release',
    area: 'Cash Disbursements',
    aliases: [
      'cash and check release',
      'payment / check release',
      'check releasing',
      'payment release',
      'cash release',
      'release cash',
      'check release',
      'release check',
      'check register',
      'checks',
      'clear check',
      'cancel check',
    ],
    summary:
      'Lists the cash of Cash Vouchers and the checks issued by Disbursement Vouchers, and records their release (and check clearing or cancellation). A Cash Advance, fund payment or Request for Payment moves forward only when its cash or all its checks are released.',
  },
  {
    moduleCode: 'PRCS',
    name: 'PCF/RF Count Sheet',
    area: 'Cash Disbursements',
    aliases: ['count sheet', 'count sheets', 'pcf count sheet', 'rf count sheet', 'petty cash count sheet', 'revolving fund count sheet'],
    summary: 'Counts petty cash or revolving fund cash by denomination, with unreleased custodian checks and outstanding vouchers.',
  },
  {
    moduleCode: 'RF',
    tools: draftTools,
    name: 'Revolving Fund',
    area: 'Cash Disbursements',
    aliases: ['revolving funds'],
    summary: 'Maintains and tracks revolving fund activity and balances.',
  },
  {
    moduleCode: 'RFR',
    tools: draftTools,
    name: 'Revolving Fund Replenishment',
    area: 'Cash Disbursements',
    aliases: ['revolving fund replenishment', 'replenish revolving fund'],
    summary: 'Prepares replenishment of a revolving fund based on supported fund activity.',
  },
  {
    moduleCode: 'RFP',
    name: 'Request For Payment',
    area: 'Cash Disbursements',
    aliases: ['request for payments', 'payment request'],
    summary: 'Creates and tracks requests for company payment before disbursement processing.',
  },
  {
    moduleCode: 'ATS',
    name: 'Advances To Suppliers',
    area: 'Cash Disbursements',
    aliases: ['advances to supplier', 'supplier advances', 'advance to supplier'],
    summary: 'Records advances paid to suppliers before final billing or settlement.',
  },
  {
    moduleCode: 'RT',
    name: 'Recurring Transactions',
    area: 'Cash Disbursements',
    aliases: ['recurring transaction', 'recurring disbursement'],
    summary: 'Maintains recurring transaction definitions for supported repeat disbursements.',
  },
]);
