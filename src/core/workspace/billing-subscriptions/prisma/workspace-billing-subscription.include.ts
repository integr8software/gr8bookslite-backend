import { CompanyUnitType, MembershipStatus, Prisma } from '#gr8neo/prisma/core';

export const WorkspaceBillingSubscriptionCompanyInclude = {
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
      paymentMethods: {
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      },
      invoices: {
        orderBy: [{ issuedAt: 'desc' }, { createdAt: 'desc' }],
        include: {
          paymentAttempts: {
            orderBy: [{ createdAt: 'desc' }],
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
    },
  },
} satisfies Prisma.CompanyInclude;

export type WorkspaceBillingSubscriptionCompanyRecord = Prisma.CompanyGetPayload<{
  include: typeof WorkspaceBillingSubscriptionCompanyInclude;
}>;
