import { BillingCycle, BillingMode, CompanyStatus, MembershipRole, MembershipStatus, SubscriptionStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CompanySubscriptionAddOnStatus, CompanyUnitType } from '#gr8neo/prisma/core';
import { applyScheduledAddOnCancellations } from '../../billing/utils/ScheduledAddOnCancellation.util';
import { WorkspaceBillingSubscriptionsService } from './workspace-billing-subscriptions.service';

jest.mock('../../billing/utils/ScheduledAddOnCancellation.util', () => ({ applyScheduledAddOnCancellations: jest.fn().mockResolvedValue(undefined) }));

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
  }) {
    const companyFindMany = jest.fn(options?.findManyImpl ?? (() => Promise.resolve([])));
    const companyFindUnique = jest.fn(options?.findUniqueImpl ?? (() => Promise.resolve(buildMockCompany())));
    const companyUpdate = jest.fn(() => Promise.resolve({}));
    const subscriptionUpdate = jest.fn(() => Promise.resolve({}));
    const paymentMethodUpsert = jest.fn(() => Promise.resolve({}));
    const paymentMethodUpdateMany = jest.fn(() => Promise.resolve({}));
    const membershipFindUnique = jest.fn(() => Promise.resolve({ role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE }));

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
      membership: { findUnique: membershipFindUnique },
      $transaction: jest.fn((fn: (tx: unknown) => unknown) => fn(prisma)),
    };

    const service = new WorkspaceBillingSubscriptionsService(prisma as never, { record: jest.fn() } as never);
    return {
      service,
      companyFindMany,
      companyFindUnique,
      companyUpdate,
      subscriptionUpdate,
      paymentMethodUpsert,
      paymentMethodUpdateMany,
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

    // Advancing the period ends the add-ons scheduled for cancellation.
    expect(applyScheduledAddOnCancellations).toHaveBeenCalledWith(expect.anything(), 1, superAdminUser.id, expect.any(Date));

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

  describe('add-on cancellation at period end', () => {
    const companyAdmin = { id: 25, role: AppRole.ADMIN, companyId: 1 } as AuthUser;

    function createAddOnService(state: {
      memberships?: { userId: number; companyId: number; role: MembershipRole; status: MembershipStatus; cancelAtPeriodEnd: boolean }[];
      units?: { id: number; companyId: number; type: CompanyUnitType; isActive: boolean; cancelAtPeriodEnd: boolean; name: string }[];
      grants?: { id: number; companyId: number; status: CompanySubscriptionAddOnStatus; cancelAtPeriodEnd: boolean; addOn: { name: string } }[];
    }) {
      const memberships = state.memberships ?? [
        { userId: 25, companyId: 1, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: false },
        { userId: 26, companyId: 1, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: false },
        { userId: 30, companyId: 1, role: MembershipRole.USER, status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: false },
        { userId: 40, companyId: 2, role: MembershipRole.USER, status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: false },
      ];
      const units = state.units ?? [
        { id: 1, companyId: 1, type: CompanyUnitType.HEAD_OFFICE, isActive: true, cancelAtPeriodEnd: false, name: 'HO' },
        { id: 4, companyId: 1, type: CompanyUnitType.BRANCH, isActive: true, cancelAtPeriodEnd: false, name: 'Cebu' },
        { id: 9, companyId: 2, type: CompanyUnitType.BRANCH, isActive: true, cancelAtPeriodEnd: false, name: 'Other' },
      ];
      const grants = state.grants ?? [
        { id: 70, companyId: 1, status: CompanySubscriptionAddOnStatus.ACTIVE, cancelAtPeriodEnd: false, addOn: { name: 'Reporting' } },
        { id: 90, companyId: 2, status: CompanySubscriptionAddOnStatus.ACTIVE, cancelAtPeriodEnd: false, addOn: { name: 'Other' } },
      ];
      type Where = Record<string, unknown>;
      const membershipKey = (where: Where) => where.userId_companyId as { userId: number; companyId: number };
      const prisma = {
        addOn: { findMany: jest.fn().mockResolvedValue([]) },
        company: { findUnique: jest.fn().mockResolvedValue(buildMockCompany()) },
        membership: {
          findUnique: jest.fn(({ where }: { where: Where }) => {
            const key = membershipKey(where);
            const row = memberships.find((m) => m.userId === key.userId && m.companyId === key.companyId);
            return Promise.resolve(row ? { ...row, user: { name: `User ${row.userId}` } } : null);
          }),
          count: jest.fn(({ where }: { where: Where }) =>
            Promise.resolve(
              memberships.filter(
                (m) =>
                  m.companyId === where.companyId &&
                  m.role === where.role &&
                  m.status === where.status &&
                  (where.cancelAtPeriodEnd === undefined || m.cancelAtPeriodEnd === where.cancelAtPeriodEnd) &&
                  m.userId !== (where.userId as { not: number }).not,
              ).length,
            ),
          ),
          update: jest.fn(({ where, data }: { where: Where; data: { cancelAtPeriodEnd: boolean } }) => {
            const key = membershipKey(where);
            const row = memberships.find((m) => m.userId === key.userId && m.companyId === key.companyId)!;
            row.cancelAtPeriodEnd = data.cancelAtPeriodEnd;
            return Promise.resolve(row);
          }),
        },
        companyUnit: {
          findUnique: jest.fn(({ where }: { where: { id: number } }) => Promise.resolve(units.find((u) => u.id === where.id) ?? null)),
          update: jest.fn(({ where, data }: { where: { id: number }; data: { cancelAtPeriodEnd: boolean } }) => {
            const row = units.find((u) => u.id === where.id)!;
            row.cancelAtPeriodEnd = data.cancelAtPeriodEnd;
            return Promise.resolve(row);
          }),
        },
        companySubscriptionAddOn: {
          findFirst: jest.fn(({ where }: { where: { id: number; companySubscription: { companyId: number } } }) =>
            Promise.resolve(grants.find((g) => g.id === where.id && g.companyId === where.companySubscription.companyId) ?? null),
          ),
          update: jest.fn(({ where, data }: { where: { id: number }; data: { cancelAtPeriodEnd: boolean } }) => {
            const row = grants.find((g) => g.id === where.id)!;
            row.cancelAtPeriodEnd = data.cancelAtPeriodEnd;
            return Promise.resolve(row);
          }),
        },
      };
      const auditLogs = { record: jest.fn().mockResolvedValue(undefined) };
      const service = new WorkspaceBillingSubscriptionsService(prisma as never, auditLogs as never);
      return { service, prisma, auditLogs, memberships, units, grants };
    }

    it('schedules and undoes a user seat, audit-logging both, and returns the refreshed company item', async () => {
      const { service, memberships, auditLogs } = createAddOnService({});

      const item = await service.setUserCancelAtPeriodEnd(companyAdmin, 1, 30, true);
      expect(item.companyId).toBe(1);
      expect(memberships.find((m) => m.userId === 30)?.cancelAtPeriodEnd).toBe(true);

      await service.setUserCancelAtPeriodEnd(companyAdmin, 1, 30, false);
      expect(memberships.find((m) => m.userId === 30)?.cancelAtPeriodEnd).toBe(false);
      expect(auditLogs.record).toHaveBeenCalledTimes(2);
      expect(auditLogs.record).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: 25, companyId: 1, entityType: 'Membership', entityId: 30 }));
    });

    it('schedules and undoes a branch and a module add-on', async () => {
      const { service, units, grants } = createAddOnService({});

      await service.setUnitCancelAtPeriodEnd(companyAdmin, 1, 4, true);
      await service.setModuleCancelAtPeriodEnd(companyAdmin, 1, 70, true);
      expect(units.find((u) => u.id === 4)?.cancelAtPeriodEnd).toBe(true);
      expect(grants.find((g) => g.id === 70)?.cancelAtPeriodEnd).toBe(true);

      await service.setUnitCancelAtPeriodEnd(companyAdmin, 1, 4, false);
      await service.setModuleCancelAtPeriodEnd(companyAdmin, 1, 70, false);
      expect(units.find((u) => u.id === 4)?.cancelAtPeriodEnd).toBe(false);
      expect(grants.find((g) => g.id === 70)?.cancelAtPeriodEnd).toBe(false);
    });

    it('allows only company admins or super admins', async () => {
      const { service, prisma } = createAddOnService({});
      const member = { id: 30, role: AppRole.USER, companyId: 1 } as AuthUser;

      await expect(service.setUserCancelAtPeriodEnd(member, 1, 30, true)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.membership.update).not.toHaveBeenCalled();
    });

    it('rejects scheduling the last admin, counting only ACTIVE admins that are not scheduled themselves', async () => {
      const { service, memberships } = createAddOnService({
        memberships: [
          { userId: 25, companyId: 1, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: false },
          { userId: 26, companyId: 1, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: true },
          { userId: 27, companyId: 1, role: MembershipRole.ADMIN, status: MembershipStatus.INVITED, cancelAtPeriodEnd: false },
        ],
      });

      await expect(service.setUserCancelAtPeriodEnd(superAdminUser, 1, 25, true)).rejects.toThrow(
        new BadRequestException('Cannot remove the last company admin.'),
      );
      expect(memberships.find((m) => m.userId === 25)?.cancelAtPeriodEnd).toBe(false);

      // Undo never needs the guard.
      await expect(service.setUserCancelAtPeriodEnd(superAdminUser, 1, 26, false)).resolves.toBeDefined();
      await expect(service.setUserCancelAtPeriodEnd(superAdminUser, 1, 25, true)).resolves.toBeDefined();
    });

    it('rejects the head office', async () => {
      const { service } = createAddOnService({});
      await expect(service.setUnitCancelAtPeriodEnd(companyAdmin, 1, 1, true)).rejects.toThrow(new BadRequestException('Head office cannot be cancelled.'));
    });

    it("returns 404 for another company's user, unit and module", async () => {
      const { service } = createAddOnService({});
      await expect(service.setUserCancelAtPeriodEnd(companyAdmin, 1, 40, true)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.setUnitCancelAtPeriodEnd(companyAdmin, 1, 9, true)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.setModuleCancelAtPeriodEnd(companyAdmin, 1, 90, true)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns 404 on undo once the cycle rolled over and the item was removed', async () => {
      const { service, prisma } = createAddOnService({
        memberships: [
          { userId: 25, companyId: 1, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: false },
          { userId: 30, companyId: 1, role: MembershipRole.USER, status: MembershipStatus.REMOVED, cancelAtPeriodEnd: false },
        ],
        units: [{ id: 4, companyId: 1, type: CompanyUnitType.BRANCH, isActive: false, cancelAtPeriodEnd: false, name: 'Cebu' }],
        grants: [{ id: 70, companyId: 1, status: CompanySubscriptionAddOnStatus.CANCELED, cancelAtPeriodEnd: false, addOn: { name: 'Reporting' } }],
      });

      await expect(service.setUserCancelAtPeriodEnd(companyAdmin, 1, 30, false)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.setUnitCancelAtPeriodEnd(companyAdmin, 1, 4, false)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.setModuleCancelAtPeriodEnd(companyAdmin, 1, 70, false)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.membership.update).not.toHaveBeenCalled();
      expect(prisma.companyUnit.update).not.toHaveBeenCalled();
      expect(prisma.companySubscriptionAddOn.update).not.toHaveBeenCalled();
    });
  });
});
