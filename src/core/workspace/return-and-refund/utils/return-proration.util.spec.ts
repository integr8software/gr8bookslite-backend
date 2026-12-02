import { suggestReturnAmountInCents } from './return-proration.util';

describe('suggestReturnAmountInCents', () => {
  const base = {
    amountInCents: 10000,
    refundableInCents: 10000,
    periodStartAt: new Date('2026-12-01T00:00:00Z'),
    periodEndAt: new Date('2026-12-31T00:00:00Z'),
    now: new Date('2026-12-16T00:00:00Z'),
  };

  it('suggests the unused share of the period', () => {
    expect(suggestReturnAmountInCents(base)).toBe(5000);
  });

  it('caps the suggestion at the refundable balance', () => {
    expect(suggestReturnAmountInCents({ ...base, refundableInCents: 3000 })).toBe(3000);
  });

  it('suggests 0 once the period has ended', () => {
    expect(suggestReturnAmountInCents({ ...base, now: new Date('2027-01-05T00:00:00Z') })).toBe(0);
  });

  it('suggests the full refundable balance before the period starts', () => {
    expect(suggestReturnAmountInCents({ ...base, now: new Date('2026-11-20T00:00:00Z') })).toBe(10000);
  });

  it('suggests 0 for a zero-length or inverted period', () => {
    expect(suggestReturnAmountInCents({ ...base, periodEndAt: base.periodStartAt })).toBe(0);
  });

  it('falls back to the refundable balance when a period date is missing', () => {
    expect(suggestReturnAmountInCents({ ...base, periodEndAt: null, refundableInCents: 7000 })).toBe(7000);
  });
});
