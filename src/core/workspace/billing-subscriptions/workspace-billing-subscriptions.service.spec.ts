import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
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
      units: [],
      memberships: [],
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
    targetMembership?: unknown;
    otherAdmins?: number;
    unit?: unknown;
  }) {
    const companyFindMany = jest.fn(options?.findManyImpl ?? (() => Promise.resolve([])));
    const companyFindUnique = jest.fn(options?.findUniqueImpl ?? (() => Promise.resolve(buildMockCompany())));
    const companyUpdate = jest.fn(() => Promise.resolve({}));
    const subscriptionUpdate = jest.fn(() => Promise.resolve({}));
    const paymentMethodUpsert = jest.fn(() => Promise.resolve({}));
    const paymentMethodUpdateMany = jest.fn(() => Promise.resolve({}));
    const membershipFindUnique = jest.fn((args?: { where?: { userId_companyId?: { userId: number } } }) =>
      Promise.resolve(
        options?.targetMembership !== undefined && args?.where?.userId_companyId?.userId === 55
          ? options.targetMembership
          : { role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE },
      ),
    );
    const membershipUpdate = jest.fn(() => Promise.resolve({}));
    const membershipCount = jest.fn(() => Promise.resolve(options?.otherAdmins ?? 1));
    const companyUnitFindUnique = jest.fn(() => Promise.resolve(options?.unit ?? null));
    const refundPayment = jest.fn(() => Promise.resolve());
    const deactivateUnit = jest.fn(() => Promise.resolve({}));
    const auditRecord = jest.fn(() => Promise.resolve());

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
        update: membershipUpdate,
        count: membershipCount,
      },
      companyUnit: { findUnique: companyUnitFindUnique },
    };

    const service = new WorkspaceBillingSubscriptionsService(
      prisma as never,
      { refundPayment } as never,
      { deactivateUnit } as never,
      { record: auditRecord } as never,
    );
    return {
      service,
      companyFindMany,
      companyFindUnique,
      companyUpdate,
      subscriptionUpdate,
      paymentMethodUpsert,
      paymentMethodUpdateMany,
      membershipFindUnique,
      membershipUpdate,
      refundPayment,
      deactivateUnit,
      auditRecord,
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
    expect(response.canRefund).toBe(true);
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
    expect(response.canRefund).toBe(false);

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

  it('refundPayment delegates to BillingRefundService and returns the mapped company', async () => {
    const { service, refundPayment } = createService();
    const dto = { amountInCents: 1000, reason: 'REQUESTED_BY_CUSTOMER' } as never;

    const result = await service.refundPayment(superAdminUser, 1, 9, dto);

    expect(refundPayment).toHaveBeenCalledWith(superAdminUser, 1, 9, dto);
    expect(result.companyId).toBe(1);
  });

  describe('cancelUnitAddOn', () => {
    it('deactivates a branch of the company', async () => {
      const { service, deactivateUnit } = createService({ unit: { id: 7, companyId: 1, isActive: true } });

      const result = await service.cancelUnitAddOn(superAdminUser, 1, 7);

      expect(deactivateUnit).toHaveBeenCalledWith(superAdminUser, 7);
      expect(result.companyId).toBe(1);
    });

    it('rejects a unit from another company', async () => {
      const { service, deactivateUnit } = createService({ unit: { id: 7, companyId: 2, isActive: true } });

      await expect(service.cancelUnitAddOn(superAdminUser, 1, 7)).rejects.toBeInstanceOf(NotFoundException);
      expect(deactivateUnit).not.toHaveBeenCalled();
    });

    it('rejects an inactive unit', async () => {
      const { service, deactivateUnit } = createService({ unit: { id: 7, companyId: 1, isActive: false } });

      await expect(service.cancelUnitAddOn(superAdminUser, 1, 7)).rejects.toBeInstanceOf(NotFoundException);
      expect(deactivateUnit).not.toHaveBeenCalled();
    });
  });

  describe('cancelUserAddOn', () => {
    const member = {
      role: MembershipRole.USER,
      status: MembershipStatus.ACTIVE,
      user: { name: 'Jane Doe' },
      company: { name: 'Gr8Books HQ' },
    };

    it('marks the membership REMOVED and records audit', async () => {
      const { service, membershipUpdate, auditRecord } = createService({ targetMembership: member });

      await service.cancelUserAddOn(superAdminUser, 1, 55);

      expect(membershipUpdate).toHaveBeenCalledWith({
        where: { userId_companyId: { userId: 55, companyId: 1 } },
        data: { status: MembershipStatus.REMOVED },
      });
      expect(auditRecord).toHaveBeenCalledWith({
        actorUserId: 1,
        action: 'DELETE',
        companyId: 1,
        entityType: 'Membership',
        entityId: 55,
        metadata: {
          description: 'Jane Doe was removed from Gr8Books HQ (user add-on cancelled).',
          module: 'Billing & Subscription',
        },
      });
    });

    it('rejects a user without membership in the company', async () => {
      const { service, membershipUpdate } = createService({ targetMembership: null });

      await expect(service.cancelUserAddOn(superAdminUser, 1, 55)).rejects.toBeInstanceOf(NotFoundException);
      expect(membershipUpdate).not.toHaveBeenCalled();
    });

    it('refuses to remove the last active admin', async () => {
      const { service, membershipUpdate } = createService({
        targetMembership: { ...member, role: MembershipRole.ADMIN },
        otherAdmins: 0,
      });

      await expect(service.cancelUserAddOn(superAdminUser, 1, 55)).rejects.toBeInstanceOf(BadRequestException);
      expect(membershipUpdate).not.toHaveBeenCalled();
    });

    it('non-admin member cannot cancel add-ons', async () => {
      const { service, membershipFindUnique, membershipUpdate } = createService({ targetMembership: member });
      membershipFindUnique.mockResolvedValueOnce({ role: MembershipRole.USER, status: MembershipStatus.ACTIVE });
      const memberUser = { ...superAdminUser, id: 30, role: AppRole.USER } as AuthUser;

      await expect(service.cancelUserAddOn(memberUser, 1, 55)).rejects.toBeInstanceOf(ForbiddenException);
      expect(membershipUpdate).not.toHaveBeenCalled();
    });
  });
});
