import { amountsMatch, getCreditMemoTotals, roundCurrency } from './credit-memo-totals.util';

describe('credit-memo-totals.util', () => {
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

  describe('getCreditMemoTotals', () => {
    it('calculates total debit and credit accurately', () => {
      const entries = [
        { debit: 100.5, credit: 0 },
        { debit: 0, credit: 50.25 },
        { debit: 0, credit: 50.25 },
      ];

      const totals = getCreditMemoTotals(entries);
      expect(totals.debit).toBe(100.5);
      expect(totals.credit).toBe(100.5);
    });

    it('handles empty entries array', () => {
      expect(getCreditMemoTotals([])).toEqual({ credit: 0, debit: 0 });
    });

    it('handles null or missing credit/debit values', () => {
      const entries = [
        { debit: '' as unknown as number, credit: null as unknown as number },
        { debit: 25.5, credit: 0 },
      ];

      const totals = getCreditMemoTotals(entries);
      expect(totals.debit).toBe(25.5);
      expect(totals.credit).toBe(0);
    });
  });

  describe('amountsMatch', () => {
    it('returns true when amounts are within 0.01 tolerance', () => {
      expect(amountsMatch(100.0, 100.0)).toBe(true);
      expect(amountsMatch(100.004, 100.002)).toBe(true);
    });

    it('returns false when amounts differ by 0.01 or more', () => {
      expect(amountsMatch(100.0, 100.05)).toBe(false);
      expect(amountsMatch(100.0, 105.0)).toBe(false);
    });
  });
});
