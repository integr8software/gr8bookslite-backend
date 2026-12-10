import { TermDateMode } from '#gr8neo/prisma/books';

/**
 * Due date = base date + term period, in UTC calendar days.
 * MONTH and YEAR terms keep the day of month and clamp to the month end (31 Jan + 1 month = 28/29 Feb).
 * Example: 17 Nov 2026 + 120 days = 17 Mar 2027.
 */
export function calculateTermDueDate(baseDate: Date, term: { dateMode: TermDateMode; period: number }) {
  const dueDate = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth(), baseDate.getUTCDate()));
  const period = Math.max(0, term.period);

  if (term.dateMode === TermDateMode.MONTH || term.dateMode === TermDateMode.YEAR) {
    const monthsToAdd = term.dateMode === TermDateMode.YEAR ? period * 12 : period;
    const day = dueDate.getUTCDate();
    dueDate.setUTCDate(1);
    dueDate.setUTCMonth(dueDate.getUTCMonth() + monthsToAdd);
    const lastDay = new Date(Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth() + 1, 0)).getUTCDate();
    dueDate.setUTCDate(Math.min(day, lastDay));
    return dueDate;
  }

  dueDate.setUTCDate(dueDate.getUTCDate() + period);
  return dueDate;
}
