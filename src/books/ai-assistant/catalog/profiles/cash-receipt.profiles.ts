import { AiModuleTools } from '../ai-module-profile.types';
import { defineAiModuleProfiles } from './profile.helpers';

const draftTools = [AiModuleTools.EXPLAIN, AiModuleTools.OPEN, AiModuleTools.TRANSACTION_PREPARE] as const;

export const CashReceiptProfiles = defineAiModuleProfiles([
  {
    moduleCode: 'OR',
    tools: draftTools,
    name: 'Official Receipt',
    area: 'Cash Receipt',
    aliases: ['official receipts', 'customer official receipt'],
    summary: 'Records official receipts for supported customer payment and collection workflows.',
  },
  {
    moduleCode: 'CR',
    tools: draftTools,
    name: 'Collection Receipt',
    area: 'Cash Receipt',
    aliases: ['collection receipts', 'customer collection'],
    summary: 'Records collections received from customers and their supported payment details.',
  },
  {
    moduleCode: 'AR',
    tools: draftTools,
    name: 'Acknowledgement Receipt',
    area: 'Cash Receipt',
    aliases: ['acknowledgment receipt', 'acknowledgement receipts'],
    summary: 'Acknowledges money or items received before or outside an official receipt workflow.',
  },
  {
    moduleCode: 'PVR',
    tools: draftTools,
    name: 'Provisional Receipt',
    area: 'Cash Receipt',
    aliases: ['provisional receipts', 'temporary receipt'],
    summary: 'Records temporary receipts that are pending final confirmation or official processing.',
  },
  {
    moduleCode: 'BR',
    name: 'Bank Reconciliation',
    area: 'Cash Receipt',
    aliases: ['reconcile bank', 'bank matching'],
    summary: 'Matches company accounting records against bank transactions and balances.',
  },
  {
    moduleCode: 'PDCW',
    name: 'Post Dated Check',
    area: 'Cash Receipt',
    aliases: ['post-dated check', 'post dated checks', 'PDC'],
    summary: 'Registers and monitors post-dated checks and their current processing status.',
  },
  {
    moduleCode: 'BD',
    name: 'Bank Deposit',
    area: 'Cash Receipt',
    aliases: ['bank deposits', 'deposit slip', 'deposit to bank'],
    summary: 'Records deposits of collected funds to company bank accounts.',
  },
]);
