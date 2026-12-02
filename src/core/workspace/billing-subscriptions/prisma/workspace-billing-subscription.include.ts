import { CompanySubscriptionAddOnStatus, CompanyUnitType, MembershipStatus, Prisma } from '#gr8neo/prisma/core';

export const WorkspaceBillingMembershipSelect = {
  userId: true,
  role: true,
  cancelAtPeriodEnd: true,
  user: { select: { name: true, email: true } },
} satisfies Prisma.MembershipSelect;

// Lists every member's email, so findAll loads memberships separately and only for companies the caller can bill.
export const WorkspaceBillingSubscriptionListInclude = {
  _count: {
    select: {
      memberships: {
        where: {
          status: {
            not: MembershipStatus.REMOVED,
          },
        },
      },
      units: {
        where: {
          isActive: true,
          type: {
            in: [CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE],
          },
        },
      },
    },
  },
  units: {
    where: { isActive: true, type: { in: [CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] } },
    select: { id: true, name: true, type: true, cancelAtPeriodEnd: true },
    orderBy: [{ id: 'asc' }],
  },
  createdByUser: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
  subscriptions: {
    orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    include: {
      plan: {
        include: {
          prices: {
            where: {
              isActive: true,
            },
            orderBy: [{ billingCycle: 'asc' }],
          },
          usageRules: {
            where: {
              isActive: true,
            },
            orderBy: [{ metric: 'asc' }],
          },
          discountTiers: {
            where: {
              isActive: true,
            },
            orderBy: [{ metric: 'asc' }, { thresholdCount: 'asc' }],
          },
        },
      },
      planPrice: true,
      addOns: {
        where: { status: CompanySubscriptionAddOnStatus.ACTIVE },
        include: { addOn: { include: { prices: { where: { isActive: true } } } } },
        orderBy: [{ id: 'asc' }],
      },
      paymentMethods: {
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      },
      invoices: {
        orderBy: [{ issuedAt: 'desc' }, { createdAt: 'desc' }],
        include: {
          paymentAttempts: {
            orderBy: [{ createdAt: 'desc' }],
            include: { refunds: { select: { amountInCents: true, status: true } } },
          },
        },
      },
    },
  },
  billingPaymentMethods: {
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
  },
  billingPaymentAttempts: {
    orderBy: [{ createdAt: 'desc' }],
    include: {
      subscriptionInvoice: true,
      refunds: { select: { amountInCents: true, status: true } },
    },
  },
} satisfies Prisma.CompanyInclude;

export const WorkspaceBillingSubscriptionCompanyInclude = {
  ...WorkspaceBillingSubscriptionListInclude,
  memberships: {
    where: { status: { not: MembershipStatus.REMOVED } },
    select: WorkspaceBillingMembershipSelect,
    orderBy: [{ userId: 'asc' }],
  },
} satisfies Prisma.CompanyInclude;

export type WorkspaceBillingSubscriptionCompanyRecord = Prisma.CompanyGetPayload<{
  include: typeof WorkspaceBillingSubscriptionCompanyInclude;
}>;
