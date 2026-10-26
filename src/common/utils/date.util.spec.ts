import { BadRequestException } from '@nestjs/common';
import { TermDateMode, TermType } from '#gr8neo/prisma/books';
import { calculateTermDueDate, parseUtcDateOnly } from './date.util';

describe('date utilities', () => {
  it('parses a date-only value at UTC midnight', () => {
    expect(parseUtcDateOnly('2026-07-24')).toEqual(new Date('2026-07-24T00:00:00.000Z'));
  });

  it('accepts an ISO timestamp and uses its date component', () => {
    expect(parseUtcDateOnly('2026-07-24T15:30:00.000Z')).toEqual(new Date('2026-07-24T00:00:00.000Z'));
  });

  it('rejects impossible calendar dates', () => {
    expect(() => parseUtcDateOnly('2026-02-31', 'effectiveFrom')).toThrow(BadRequestException);
  });

  it('rejects a date prefix followed by a non-ISO suffix', () => {
    expect(() => parseUtcDateOnly('2026-07-24-invalid')).toThrow(BadRequestException);
  });

  describe('calculateTermDueDate', () => {
    it('calculates due date for CREDIT terms by DAY, MONTH, and YEAR', () => {
      const dayResult = calculateTermDueDate({
        term: { termType: TermType.CREDIT, dateMode: TermDateMode.DAY, period: 30 },
        documentDate: '2026-09-01',
      });
      expect(dayResult).toEqual(new Date('2026-10-01T00:00:00.000Z'));

      const monthResult = calculateTermDueDate({
        term: { termType: TermType.CREDIT, dateMode: TermDateMode.MONTH, period: 1 },
        documentDate: '2026-09-01',
      });
      expect(monthResult).toEqual(new Date('2026-10-01T00:00:00.000Z'));

      const yearResult = calculateTermDueDate({
        term: { termType: TermType.CREDIT, dateMode: TermDateMode.YEAR, period: 1 },
        documentDate: '2026-09-01',
      });
      expect(yearResult).toEqual(new Date('2027-09-01T00:00:00.000Z'));
    });
  });
});
