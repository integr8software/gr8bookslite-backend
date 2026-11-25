import { TermDateMode } from '#gr8neo/prisma/books';
import { calculateTermDueDate } from './terms-due-date.util';

describe('calculateTermDueDate', () => {
  const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

  it('adds days across the year end (17 Nov 2026 + 120 days = 17 Mar 2027)', () => {
    expect(calculateTermDueDate(date('2026-11-17'), { dateMode: TermDateMode.DAY, period: 120 })).toEqual(date('2027-03-17'));
  });

  it('adds months and clamps to the month end', () => {
    expect(calculateTermDueDate(date('2027-01-31'), { dateMode: TermDateMode.MONTH, period: 1 })).toEqual(date('2027-02-28'));
  });

  it('adds years', () => {
    expect(calculateTermDueDate(date('2028-02-29'), { dateMode: TermDateMode.YEAR, period: 1 })).toEqual(date('2029-02-28'));
  });

  it('ignores the time of day of the base date', () => {
    expect(calculateTermDueDate(new Date('2026-11-17T15:30:00.000Z'), { dateMode: TermDateMode.DAY, period: 30 })).toEqual(date('2026-12-17'));
  });
});
