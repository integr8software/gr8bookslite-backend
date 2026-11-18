import {
  calculateCashAdvanceDueAt,
  calculateCashAdvanceLiquidationDueDate,
  normalizeCashAdvanceTermUnit,
  resolveCashAdvanceDueDateBasis,
  toDueDateOnly,
} from './cash-advance-due-date.util';

// Edge cases not covered by cash-advance-hour-liquidation.spec.ts.
describe('cash-advance-due-date.util', () => {
  describe('calculateCashAdvanceLiquidationDueDate', () => {
    it('clamps a month term to the last day of a leap-year February', () => {
      expect(calculateCashAdvanceLiquidationDueDate('2028-01-31', 1, 'MONTH').toISOString().slice(0, 10)).toBe('2028-02-29');
    });

    it('rolls a month term into the next year and clamps to that month end', () => {
      expect(calculateCashAdvanceLiquidationDueDate('2026-11-30', 3, 'MONTH').toISOString().slice(0, 10)).toBe('2027-02-28');
    });

    it('moves a leap-day year term to February 28 of a non-leap year', () => {
      expect(calculateCashAdvanceLiquidationDueDate('2028-02-29', 1, 'YEAR').toISOString().slice(0, 10)).toBe('2029-02-28');
    });

    it('keeps the time of day when adding days across a year boundary', () => {
      expect(calculateCashAdvanceLiquidationDueDate('2026-12-28T05:30:00.000Z', 5, 'DAY').toISOString()).toBe('2027-01-02T05:30:00.000Z');
    });

    it('returns the start date for a zero-day term', () => {
      expect(calculateCashAdvanceLiquidationDueDate('2026-11-18T00:00:00.000Z', 0, 'DAY').toISOString()).toBe('2026-11-18T00:00:00.000Z');
    });

    it('treats an HOUR term as elapsed hours', () => {
      expect(calculateCashAdvanceLiquidationDueDate('2026-11-18T10:00:00.000Z', 30, 'HOUR').toISOString()).toBe('2026-11-19T16:00:00.000Z');
    });
  });

  describe('calculateCashAdvanceDueAt', () => {
    it('gives the same calendar result for a Date and its ISO string', () => {
      const start = new Date('2026-01-31T00:00:00.000Z');
      expect(calculateCashAdvanceDueAt(start, 1, 'MONTH').toISOString()).toBe(calculateCashAdvanceDueAt(start.toISOString(), 1, 'MONTH').toISOString());
    });
  });

  describe('toDueDateOnly', () => {
    it('keeps the Manila date for an instant just before Manila midnight', () => {
      // 15:59:59 UTC is 23:59:59 in Manila (UTC+8).
      expect(toDueDateOnly(new Date('2026-11-22T15:59:59.000Z')).toISOString()).toBe('2026-11-22T00:00:00.000Z');
    });
  });

  describe('normalizeCashAdvanceTermUnit', () => {
    it.each([
      ['HOUR', 'HOUR'],
      ['MONTH', 'MONTH'],
      ['YEAR', 'YEAR'],
      ['WEEK', 'DAY'],
      [5, 'DAY'],
      [null, 'DAY'],
    ])('maps %p to %p', (unit, expected) => {
      expect(normalizeCashAdvanceTermUnit(unit)).toBe(expected);
    });
  });

  describe('resolveCashAdvanceDueDateBasis', () => {
    it('uses a valid type basis over the module default', () => {
      expect(resolveCashAdvanceDueDateBasis('ACTIVITY_COMPLETION', 'ACTUAL_ARRIVAL')).toBe('ACTIVITY_COMPLETION');
      expect(resolveCashAdvanceDueDateBasis('CASH_RELEASE', 'ACTUAL_ARRIVAL')).toBe('CASH_RELEASE');
    });

    it('inherits the module default for an unknown or lower-case basis', () => {
      expect(resolveCashAdvanceDueDateBasis('UNKNOWN', 'CASH_RELEASE')).toBe('CASH_RELEASE');
      expect(resolveCashAdvanceDueDateBasis('actual_arrival', 'CASH_RELEASE')).toBe('CASH_RELEASE');
    });
  });
});
