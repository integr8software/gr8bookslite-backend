import { CompanyUnitType, MembershipStatus, Prisma, SubscriptionInvoiceStatus } from '#gr8neo/prisma/core';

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
    take: 1,
    orderBy: {
      createdAt: 'desc',
    },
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
        where: {
          status: SubscriptionInvoiceStatus.OPEN,
        },
        select: {
          id: true,
          amountDueInCents: true,
          totalAmountInCents: true,
          status: true,
        },
      },
    },
  },
  billingPaymentMethods: {
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
  },
} satisfies Prisma.CompanyInclude;

export type WorkspaceBillingSubscriptionCompanyRecord = Prisma.CompanyGetPayload<{
  include: typeof WorkspaceBillingSubscriptionCompanyInclude;
}>;
