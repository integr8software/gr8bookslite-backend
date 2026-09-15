import { amountsMatch, getDebitMemoTotals, roundCurrency } from './debit-memo-totals.util';

describe('debit-memo-totals.util', () => {
  describe('roundCurrency', () => {
    it('rounds numbers to two decimal places', () => {
      expect(roundCurrency(10.555)).toBe(10.56);
      expect(roundCurrency(10.554)).toBe(10.55);
      expect(roundCurrency(0)).toBe(0);
    });

    it('returns 0 for non-finite values', () => {
      expect(roundCurrency(NaN)).toBe(0);
      expect(roundCurrency(Infinity)).toBe(0);
      expect(roundCurrency(-Infinity)).toBe(0);
    });
  });

  describe('getDebitMemoTotals', () => {
    it('calculates total debit and credit accurately', () => {
      const entries = [
        { debit: 200.75, credit: 0 },
        { debit: 0, credit: 100.25 },
        { debit: 0, credit: 100.5 },
      ];

      const totals = getDebitMemoTotals(entries);
      expect(totals.debit).toBe(200.75);
      expect(totals.credit).toBe(200.75);
    });

    it('handles empty entries array', () => {
      expect(getDebitMemoTotals([])).toEqual({ credit: 0, debit: 0 });
    });

    it('handles null or missing credit/debit values', () => {
      const entries = [
        { debit: '' as unknown as number, credit: null as unknown as number },
        { debit: 50.5, credit: 0 },
      ];

      const totals = getDebitMemoTotals(entries);
      expect(totals.debit).toBe(50.5);
      expect(totals.credit).toBe(0);
    });
  });

  describe('amountsMatch', () => {
    it('returns true when amounts are within 0.01 tolerance', () => {
      expect(amountsMatch(50.0, 50.0)).toBe(true);
      expect(amountsMatch(50.004, 50.002)).toBe(true);
    });

    it('returns false when amounts differ by 0.01 or more', () => {
      expect(amountsMatch(50.0, 50.05)).toBe(false);
      expect(amountsMatch(50.0, 55.0)).toBe(false);
    });
  });
});
