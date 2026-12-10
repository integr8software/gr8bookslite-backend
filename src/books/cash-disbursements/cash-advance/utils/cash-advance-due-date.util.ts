export type CashAdvanceTermUnit = 'DAY' | 'MONTH' | 'YEAR' | 'HOUR';
export type CashAdvanceDueDateBasis = 'CASH_RELEASE' | 'ACTUAL_ARRIVAL' | 'ACTIVITY_COMPLETION';

/** A Cash Advance Type basis overrides the Module Settings default; unknown values inherit it. */
export function resolveCashAdvanceDueDateBasis(typeBasis: string | null | undefined, fallback: CashAdvanceDueDateBasis): CashAdvanceDueDateBasis {
  return typeBasis === 'CASH_RELEASE' || typeBasis === 'ACTUAL_ARRIVAL' || typeBasis === 'ACTIVITY_COMPLETION' ? typeBasis : fallback;
}

/** Older snapshots stored `HOURS`; Term Maintenance stores `HOUR`. */
export function normalizeCashAdvanceTermUnit(unit: unknown): CashAdvanceTermUnit {
  return unit === 'HOUR' || unit === 'HOURS' ? 'HOUR' : unit === 'MONTH' || unit === 'YEAR' ? unit : 'DAY';
}

/** Exact liquidation due instant. HOUR terms are elapsed hours (not business hours). */
export function calculateCashAdvanceDueAt(start: Date | string, period: number, unit: CashAdvanceTermUnit): Date {
  if (unit === 'HOUR') return new Date(new Date(start).getTime() + period * 3600000);
  return calculateCashAdvanceLiquidationDueDate(typeof start === 'string' ? start : start.toISOString(), period, unit);
}

/** Manila calendar date of an instant, for the legacy date-only `liquidation_due_date` column. */
export function toDueDateOnly(dueAt: Date): Date {
  return new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(dueAt)}T00:00:00.000Z`);
}

export function calculateCashAdvanceLiquidationDueDate(documentDate: string, period: number, dateMode: CashAdvanceTermUnit): Date {
  if (dateMode === 'HOUR') return calculateCashAdvanceDueAt(documentDate, period, dateMode);
  const start = new Date(documentDate);
  const due = new Date(start);
  if (dateMode === 'DAY') {
    due.setUTCDate(due.getUTCDate() + period);
  } else {
    const targetMonth = due.getUTCMonth() + (dateMode === 'MONTH' ? period : period * 12);
    const lastDay = new Date(Date.UTC(due.getUTCFullYear(), targetMonth + 1, 0)).getUTCDate();
    due.setUTCDate(1);
    due.setUTCMonth(targetMonth);
    due.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  }
  return due;
}
