import { BillingCycle, BillingMode, CompanyStatus, MembershipRole, MembershipStatus, SubscriptionStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { WorkspaceBillingSubscriptionsService } from './workspace-billing-subscriptions.service';

describe('WorkspaceBillingSubscriptionsService', () => {
  const superAdminUser: AuthUser = {
    id: 1,
    email: 'super@gr8books.com',
    name: 'Super Admin',
    role: AppRole.SUPER_ADMIN,
    companyId: null,
    unitId: null,
    permissions: [],
  } as never;

  function buildMockCompany(overrides: Record<string, unknown> = {}) {
    const now = new Date('2026-06-05T12:00:00.000Z');
    return {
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
          currentPeriodStartAt: new Date('2026-05-01T00:00:00.000Z'),
          startsAt: new Date('2026-05-01T00:00:00.000Z'),
          nextBillingAt: new Date('2026-06-01T00:00:00.000Z'),
          endsAt: new Date('2026-06-01T00:00:00.000Z'),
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
          paymentMethods: [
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
          invoices: [],
        },
      ],
      ...overrides,
    };
  }

  function createService(options?: {
    findManyImpl?: (args: { where?: unknown }) => Promise<unknown[]>;
    findUniqueImpl?: (args: { where?: unknown }) => Promise<unknown>;
  }) {
    const companyFindMany = jest.fn(options?.findManyImpl ?? (() => Promise.resolve([])));
    const companyFindUnique = jest.fn(options?.findUniqueImpl ?? (() => Promise.resolve(buildMockCompany())));
    const companyUpdate = jest.fn(() => Promise.resolve({}));
    const subscriptionUpdate = jest.fn(() => Promise.resolve({}));
    const paymentMethodUpsert = jest.fn(() => Promise.resolve({}));
    const paymentMethodUpdateMany = jest.fn(() => Promise.resolve({}));
    const membershipFindUnique = jest.fn(() =>
      Promise.resolve({
        role: MembershipRole.ADMIN,
        status: MembershipStatus.ACTIVE,
      }),
    );

    const prisma = {
      addOn: { findMany: jest.fn().mockResolvedValue([]) },
      company: {
        findMany: companyFindMany,
        findUnique: companyFindUnique,
        update: companyUpdate,
      },
      companySubscription: {
        update: subscriptionUpdate,
      },
      billingPaymentMethod: {
        upsert: paymentMethodUpsert,
        updateMany: paymentMethodUpdateMany,
      },
      membership: {
        findUnique: membershipFindUnique,
      },
    };

    const service = new WorkspaceBillingSubscriptionsService(prisma as never);
    return {
      service,
      companyFindMany,
      companyFindUnique,
      companyUpdate,
      subscriptionUpdate,
      paymentMethodUpsert,
      paymentMethodUpdateMany,
      membershipFindUnique,
    };
  }

  it('fetches all companies without membership filter for SUPER_ADMIN and deduplicates payment methods', async () => {
    const { service, companyFindMany } = createService({
      findManyImpl: () =>
        Promise.resolve([
          buildMockCompany(),
          buildMockCompany({
            id: 2,
            name: 'Cebu Services',
            subscriptions: [],
          }),
        ]),
    });

    const response = await service.findAll(superAdminUser);

    const [callArgs] = companyFindMany.mock.calls[0] ?? [];
    expect(callArgs?.where).toBeUndefined();
    expect(response.summary.companyCount).toBe(2);
    expect(response.companies).toHaveLength(2);
    expect(response.paymentMethods).toHaveLength(1);
    expect(response.paymentMethods[0]?.externalPaymentMethodId).toBe('pm_visa_4242');
  });

  it('scopes company query to non-removed memberships for regular ADMIN users', async () => {
    const { service, companyFindMany } = createService();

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

  it('updates payment method to AUTO mode and upserts default card', async () => {
    const { service, paymentMethodUpsert, subscriptionUpdate } = createService();

    const updated = await service.updatePaymentMethod(superAdminUser, 1, {
      billingMode: BillingMode.AUTO,
      paymentMethodId: 'pm_new_8888',
      brand: 'Mastercard',
      last4: '8888',
      expMonth: 11,
      expYear: 2029,
    });

    expect(paymentMethodUpsert).toHaveBeenCalledTimes(1);
    expect(subscriptionUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: {
        billingMode: BillingMode.AUTO,
        autoRenew: true,
        externalPaymentMethodId: 'pm_new_8888',
      },
    });
    expect(updated.companyId).toBe(1);
  });

  it('unlinks payment method and switches subscription to MANUAL mode', async () => {
    const { service, paymentMethodUpdateMany, subscriptionUpdate } = createService();

    await service.unlinkPaymentMethod(superAdminUser, 1);

    expect(paymentMethodUpdateMany).toHaveBeenCalledWith({
      where: { companySubscriptionId: 100 },
      data: { isDefault: false },
    });
    expect(subscriptionUpdate).toHaveBeenCalledWith({
      where: { id: 100 },
      data: {
        billingMode: BillingMode.MANUAL,
        autoRenew: false,
        externalPaymentMethodId: null,
      },
    });
  });

  it('renews subscription in AUTO mode and advances billing period', async () => {
    const { service, subscriptionUpdate, companyUpdate } = createService();

    await service.renewSubscription(superAdminUser, 1);

    expect(subscriptionUpdate).toHaveBeenCalledTimes(1);
    expect(companyUpdate).toHaveBeenCalledWith({
      where: { id: 1 },
      data: {
        status: CompanyStatus.ACTIVE,
        isActive: true,
      },
    });
  });

  it('cancels and reactivates subscription at period end', async () => {
    const { service, subscriptionUpdate } = createService();

    await service.cancelSubscription(superAdminUser, 1);
    expect(subscriptionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 100 },
      }),
    );

    await service.reactivateSubscription(superAdminUser, 1);
    expect(subscriptionUpdate).toHaveBeenCalledTimes(2);
  });
});
