import { calculateDaysBetweenDates, calculateRenewalAndTrialState, isUpcomingOrAttentionRenewalState, toIsoDateString } from './renewal-state.util';

describe('renewal-state.util', () => {
  const fixedNow = new Date('2026-06-05T12:00:00.000Z');

  describe('toIsoDateString', () => {
    it('formats valid Date to YYYY-MM-DD and returns null for null or invalid Date', () => {
      expect(toIsoDateString(new Date('2026-06-05T15:30:00.000Z'))).toBe('2026-06-05');
      expect(toIsoDateString(null)).toBeNull();
      expect(toIsoDateString(new Date('invalid'))).toBeNull();
    });
  });

  describe('calculateDaysBetweenDates', () => {
    it('computes calendar day differences regardless of time of day', () => {
      expect(calculateDaysBetweenDates(new Date('2026-06-01T00:00:00.000Z'), fixedNow)).toBe(-4);
      expect(calculateDaysBetweenDates(new Date('2026-06-05T23:59:59.000Z'), fixedNow)).toBe(0);
      expect(calculateDaysBetweenDates(new Date('2026-06-10T01:00:00.000Z'), fixedNow)).toBe(5);
    });
  });

  describe('calculateRenewalAndTrialState', () => {
    it('returns OVERDUE when nextBillingAt is in the past', () => {
      const result = calculateRenewalAndTrialState({
        nextBillingAt: new Date('2026-06-01T00:00:00.000Z'),
        now: fixedNow,
      });

      expect(result.state).toBe('OVERDUE');
      expect(result.daysUntilRenewal).toBe(-4);
      expect(result.statusLabel).toBe('4 days overdue');
      expect(result.renewalDate).toBe('2026-06-01');
    });

    it('returns DUE_TODAY when nextBillingAt is today and computes trial end today', () => {
      const result = calculateRenewalAndTrialState({
        nextBillingAt: new Date('2026-06-05T00:00:00.000Z'),
        trialEndsAt: new Date('2026-06-05T00:00:00.000Z'),
        now: fixedNow,
      });

      expect(result.state).toBe('DUE_TODAY');
      expect(result.daysUntilRenewal).toBe(0);
      expect(result.statusLabel).toBe('Due today');
      expect(result.trialDaysRemaining).toBe(0);
      expect(result.trialStatusLabel).toBe('Trial ends today');
    });

    it('returns DUE_SOON when nextBillingAt is within 7 days', () => {
      const result = calculateRenewalAndTrialState({
        nextBillingAt: new Date('2026-06-10T00:00:00.000Z'),
        trialEndsAt: new Date('2026-06-10T00:00:00.000Z'),
        now: fixedNow,
      });

      expect(result.state).toBe('DUE_SOON');
      expect(result.daysUntilRenewal).toBe(5);
      expect(result.statusLabel).toBe('Renews in 5 days');
      expect(result.trialDaysRemaining).toBe(5);
      expect(result.trialStatusLabel).toBe('5 trial days left');
    });

    it('returns SCHEDULED when nextBillingAt is more than 7 days away', () => {
      const result = calculateRenewalAndTrialState({
        nextBillingAt: new Date('2026-06-20T00:00:00.000Z'),
        now: fixedNow,
      });

      expect(result.state).toBe('SCHEDULED');
      expect(result.daysUntilRenewal).toBe(15);
      expect(result.statusLabel).toBe('Scheduled (15d)');
    });

    it('returns Cancels at period end when cancelAtPeriodEnd is true', () => {
      const result = calculateRenewalAndTrialState({
        nextBillingAt: new Date('2026-06-08T00:00:00.000Z'),
        cancelAtPeriodEnd: true,
        now: fixedNow,
      });

      expect(result.state).toBe('SCHEDULED');
      expect(result.statusLabel).toBe('Cancels at period end');
    });

    it('returns fallback SCHEDULED when no renewal dates are present', () => {
      const result = calculateRenewalAndTrialState({ now: fixedNow });

      expect(result.state).toBe('SCHEDULED');
      expect(result.renewalDate).toBeNull();
      expect(result.daysUntilRenewal).toBeNull();
      expect(result.statusLabel).toBe('Scheduled');
    });
  });

  describe('isUpcomingOrAttentionRenewalState', () => {
    it('identifies OVERDUE, DUE_TODAY, and DUE_SOON as upcoming/attention states', () => {
      expect(isUpcomingOrAttentionRenewalState('OVERDUE')).toBe(true);
      expect(isUpcomingOrAttentionRenewalState('DUE_TODAY')).toBe(true);
      expect(isUpcomingOrAttentionRenewalState('DUE_SOON')).toBe(true);
      expect(isUpcomingOrAttentionRenewalState('SCHEDULED')).toBe(false);
    });
  });
});
