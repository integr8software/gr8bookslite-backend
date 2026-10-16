import { SubscriptionStatus } from '#gr8neo/prisma/core';

export type CompanySubscriptionAccessRecord = {
  status: SubscriptionStatus;
  trialEndsAt?: Date | null;
  endsAt?: Date | null;
};

export function resolveEffectiveSubscriptionStatus(
  subscription: CompanySubscriptionAccessRecord | null | undefined,
  now = new Date(),
): SubscriptionStatus | null {
  if (!subscription) {
    return null;
  }

  if (subscription.status === SubscriptionStatus.ACTIVE && subscription.endsAt && subscription.endsAt.getTime() < now.getTime()) {
    return SubscriptionStatus.EXPIRED;
  }

  if (subscription.status === SubscriptionStatus.TRIALING && subscription.trialEndsAt && subscription.trialEndsAt.getTime() < now.getTime()) {
    return SubscriptionStatus.EXPIRED;
  }

  return subscription.status;
}

export function getSubscriptionAccessDenialReason(subscription: CompanySubscriptionAccessRecord, now = new Date()): string | null {
  switch (subscription.status) {
    case SubscriptionStatus.ACTIVE:
      if (subscription.endsAt && subscription.endsAt.getTime() < now.getTime()) {
        return 'This company subscription has expired.';
      }

      return null;

    case SubscriptionStatus.TRIALING:
      if (subscription.trialEndsAt && subscription.trialEndsAt.getTime() < now.getTime()) {
        return 'This company trial has expired.';
      }

      return null;

    case SubscriptionStatus.PAST_DUE:
      return 'This company subscription is past due.';

    case SubscriptionStatus.INCOMPLETE:
      return 'This company subscription is awaiting initial payment.';

    case SubscriptionStatus.UNPAID:
      return 'This company subscription is unpaid.';

    case SubscriptionStatus.INCOMPLETE_CANCELED:
    case SubscriptionStatus.CANCELED:
    case SubscriptionStatus.EXPIRED:
      return 'This company subscription is no longer active.';

    default:
      return 'This company subscription is unavailable.';
  }
}
