import { SubscriptionStatus } from '#gr8neo/prisma/core';
import { getSubscriptionAccessDenialReason, resolveEffectiveSubscriptionStatus } from './subscription-access.util';

describe('subscription-access.util', () => {
  const referenceDate = new Date('2026-06-01T12:00:00.000Z');

  describe('resolveEffectiveSubscriptionStatus', () => {
    it('returns null when subscription is null or undefined', () => {
      expect(resolveEffectiveSubscriptionStatus(null, referenceDate)).toBeNull();
      expect(resolveEffectiveSubscriptionStatus(undefined, referenceDate)).toBeNull();
    });

    it('returns ACTIVE when active subscription endsAt is in the future', () => {
      const result = resolveEffectiveSubscriptionStatus(
        {
          status: SubscriptionStatus.ACTIVE,
          endsAt: new Date('2026-06-02T00:00:00.000Z'),
        },
        referenceDate,
      );

      expect(result).toBe(SubscriptionStatus.ACTIVE);
    });

    it('returns EXPIRED when active subscription endsAt is in the past', () => {
      const result = resolveEffectiveSubscriptionStatus(
        {
          status: SubscriptionStatus.ACTIVE,
          endsAt: new Date('2026-05-31T23:59:59.000Z'),
        },
        referenceDate,
      );

      expect(result).toBe(SubscriptionStatus.EXPIRED);
    });

    it('returns TRIALING when trial subscription trialEndsAt is in the future', () => {
      const result = resolveEffectiveSubscriptionStatus(
        {
          status: SubscriptionStatus.TRIALING,
          trialEndsAt: new Date('2026-06-05T00:00:00.000Z'),
        },
        referenceDate,
      );

      expect(result).toBe(SubscriptionStatus.TRIALING);
    });

    it('returns EXPIRED when trial subscription trialEndsAt is in the past', () => {
      const result = resolveEffectiveSubscriptionStatus(
        {
          status: SubscriptionStatus.TRIALING,
          trialEndsAt: new Date('2026-05-20T00:00:00.000Z'),
        },
        referenceDate,
      );

      expect(result).toBe(SubscriptionStatus.EXPIRED);
    });

    it('preserves other subscription statuses such as PAST_DUE, CANCELED, UNPAID, and INCOMPLETE', () => {
      expect(
        resolveEffectiveSubscriptionStatus(
          {
            status: SubscriptionStatus.PAST_DUE,
            endsAt: new Date('2026-05-01T00:00:00.000Z'),
          },
          referenceDate,
        ),
      ).toBe(SubscriptionStatus.PAST_DUE);

      expect(
        resolveEffectiveSubscriptionStatus(
          {
            status: SubscriptionStatus.CANCELED,
            endsAt: new Date('2026-05-01T00:00:00.000Z'),
          },
          referenceDate,
        ),
      ).toBe(SubscriptionStatus.CANCELED);

      expect(
        resolveEffectiveSubscriptionStatus(
          {
            status: SubscriptionStatus.EXPIRED,
            endsAt: new Date('2026-05-01T00:00:00.000Z'),
          },
          referenceDate,
        ),
      ).toBe(SubscriptionStatus.EXPIRED);
    });
  });

  describe('getSubscriptionAccessDenialReason', () => {
    it('allows active subscription that is not expired', () => {
      expect(
        getSubscriptionAccessDenialReason(
          {
            status: SubscriptionStatus.ACTIVE,
            endsAt: new Date('2026-06-02T00:00:00.000Z'),
            trialEndsAt: null,
          },
          referenceDate,
        ),
      ).toBeNull();
    });

    it('denies active subscription when endsAt is in the past', () => {
      expect(
        getSubscriptionAccessDenialReason(
          {
            status: SubscriptionStatus.ACTIVE,
            endsAt: new Date('2026-05-31T00:00:00.000Z'),
            trialEndsAt: null,
          },
          referenceDate,
        ),
      ).toBe('This company subscription has expired.');
    });
  });
});
