import type { Prisma } from '#gr8neo/prisma/books';
import type { CashAdvanceSettings } from './settings/cash-advance-settings.service';

type SettlementPolicySettings = Pick<CashAdvanceSettings, 'allowPartialReturns' | 'allowExcessReimbursement'>;

/** Settlement flags for one Cash Advance: its saved type snapshot wins, else the live branch settings. */
export function resolveCashAdvanceSettlementPolicy(snapshot: Prisma.JsonValue | null | undefined, settings: SettlementPolicySettings | null) {
  const saved = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : {};
  return {
    allowPartialReturns: typeof saved.allowPartialReturns === 'boolean' ? saved.allowPartialReturns : settings?.allowPartialReturns,
    allowExcessReimbursement: typeof saved.allowExcessReimbursement === 'boolean' ? saved.allowExcessReimbursement : settings?.allowExcessReimbursement,
  };
}
