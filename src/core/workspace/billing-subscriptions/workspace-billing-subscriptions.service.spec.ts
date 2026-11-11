import { BillingCycle, BillingMode, CompanyStatus, MembershipStatus, SubscriptionStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { WorkspaceBillingSubscriptionsService } from './workspace-billing-subscriptions.service';

describe('WorkspaceBillingSubscriptionsService', () => {
  function createService(findManyImpl: (args: { where?: unknown }) => Promise<unknown[]>) {
    const companyFindMany = jest.fn(findManyImpl);
    const prisma = {
      company: {
        findMany: companyFindMany,
      },
    };

    const service = new WorkspaceBillingSubscriptionsService(prisma as never);
    return { service, companyFindMany };
  }

  it('fetches all companies without membership filter for SUPER_ADMIN and deduplicates payment methods', async () => {
    const now = new Date();
    const { service, companyFindMany } = createService(() =>
      Promise.resolve([
        {
          id: 1,
          name: 'Gr8Books HQ',
          baseCurrencyCode: 'PHP',
          isActive: true,
          status: CompanyStatus.ACTIVE,
          createdAt: now,
          _count: { units: 2, memberships: 5 },
          createdByUser: null,
          billingPaymentMethods: [
            {
              id: 10,
              externalPaymentMethodId: 'pm_visa_4242',
              type: 'card',
              brand: 'Visa',
              last4: '4242',
              expMonth: 8,
              expYear: 2028,
              isDefault: true,
            },
          ],
          subscriptions: [
            {
              id: 100,
              status: SubscriptionStatus.ACTIVE,
              billingCycle: BillingCycle.MONTHLY,
              billingMode: BillingMode.AUTO,
              externalPaymentMethodId: 'pm_visa_4242',
              cancelAtPeriodEnd: false,
              startsAt: now,
              nextBillingAt: now,
              endsAt: null,
              trialEndsAt: null,
              plan: {
                id: 1,
                code: 'ACCOUNTING',
                name: 'Accounting',
                currency: 'PHP',
                prices: [{ billingCycle: BillingCycle.MONTHLY, priceInCents: 39900, compareAtInCents: null }],
                usageRules: [],
                discountTiers: [],
              },
              planPrice: null,
              paymentMethods: [],
              invoices: [],
            },
          ],
        },
        {
          id: 2,
          name: 'Cebu Services',
          baseCurrencyCode: 'PHP',
          isActive: true,
          status: CompanyStatus.ACTIVE,
          createdAt: now,
          _count: { units: 0, memberships: 1 },
          createdByUser: null,
          billingPaymentMethods: [
            {
              id: 11,
              externalPaymentMethodId: 'pm_visa_4242',
              type: 'card',
              brand: 'Visa',
              last4: '4242',
              expMonth: 8,
              expYear: 2028,
              isDefault: true,
            },
          ],
          subscriptions: [],
        },
      ]),
    );

    const superAdminUser: AuthUser = {
      id: 1,
      email: 'super@gr8books.com',
      name: 'Super Admin',
      role: AppRole.SUPER_ADMIN,
      companyId: null,
      unitId: null,
      permissions: [],
    } as never;

    const response = await service.findAll(superAdminUser);

    const [callArgs] = companyFindMany.mock.calls[0] ?? [];
    expect(callArgs?.where).toBeUndefined();
    expect(response.summary.companyCount).toBe(2);
    expect(response.companies).toHaveLength(2);
    expect(response.paymentMethods).toHaveLength(1);
    expect(response.paymentMethods[0]?.externalPaymentMethodId).toBe('pm_visa_4242');
  });

  it('scopes company query to non-removed memberships for regular ADMIN users', async () => {
    const { service, companyFindMany } = createService(() => Promise.resolve([]));

    const adminUser: AuthUser = {
      id: 25,
      email: 'admin@gr8books.com',
      name: 'Workspace Admin',
      role: AppRole.ADMIN,
      companyId: 1,
      unitId: 1,
      permissions: [],
    } as never;

    const response = await service.findAll(adminUser);

    const [callArgs] = companyFindMany.mock.calls[0] ?? [];
    expect(callArgs?.where).toEqual({
      memberships: {
        some: {
          userId: 25,
          status: {
            not: MembershipStatus.REMOVED,
          },
        },
      },
    });
    expect(response.summary.companyCount).toBe(0);
    expect(response.companies).toEqual([]);
  });
});
