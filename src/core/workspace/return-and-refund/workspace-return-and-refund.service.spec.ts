import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  BillingPaymentAttemptStatus,
  BillingPaymentPurpose,
  BillingRefundReason,
  BillingRefundStatus,
  BillingReturnRequestStatus,
  BillingReturnTargetType,
  CompanyUnitType,
  MembershipRole,
  MembershipStatus,
  Prisma,
  SubscriptionStatus,
} from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BillingReturnTargetService } from './services/billing-return-target.service';
import { WorkspaceReturnAndRefundService } from './workspace-return-and-refund.service';

describe('WorkspaceReturnAndRefundService', () => {
  const admin = { id: 5, role: AppRole.USER } as AuthUser;
  const dto = { paymentAttemptId: 1, targetType: BillingReturnTargetType.USER, targetUserId: 3, reason: BillingRefundReason.REQUESTED_BY_CUSTOMER };
  const now = new Date('2026-06-15T00:00:00.000Z');

  function createService(
    overrides: {
      attempt?: Record<string, unknown> | null;
      callerMembership?: { role: MembershipRole; status: MembershipStatus } | null;
      targetMembership?: { role: MembershipRole; status: MembershipStatus; user: { name: string } };
      otherAdmins?: number;
      createError?: Error;
      request?: Record<string, unknown> | null;
      updateCount?: number;
      existingRequest?: { id: number } | null;
      currentSubscriptionId?: number | null;
    } = {},
  ) {
    const attempt =
      overrides.attempt === null
        ? null
        : {
            id: 1,
            companyId: 10,
            status: BillingPaymentAttemptStatus.PAID,
            purpose: BillingPaymentPurpose.ADDITIONAL_USER,
            amountInCents: 10000,
            confirmedAt: new Date('2026-06-01T00:00:00.000Z'),
            createdAt: new Date('2026-06-01T00:00:00.000Z'),
            subscriptionInvoiceId: 9,
            subscriptionInvoice: { invoiceNumber: 'INV-2026-1', periodStartAt: null, periodEndAt: null },
            companySubscriptionId: 1,
            companySubscription: { nextBillingAt: new Date('2026-07-01T00:00:00.000Z'), currentPeriodStartAt: null as Date | null },
            refunds: [] as { amountInCents: number; status: BillingRefundStatus }[],
            ...overrides.attempt,
          };
    const callerMembership =
      overrides.callerMembership === undefined ? { role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE } : overrides.callerMembership;
    const targetMembership = overrides.targetMembership ?? { role: MembershipRole.USER, status: MembershipStatus.ACTIVE, user: { name: 'Ana' } };

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      billingPaymentAttempt: { findUnique: jest.fn().mockResolvedValue(attempt) },
      membership: {
        findUnique: jest.fn(({ where }: { where: { userId_companyId: { userId: number } } }) =>
          Promise.resolve(where.userId_companyId.userId === admin.id ? callerMembership : targetMembership),
        ),
        count: jest.fn().mockResolvedValue(overrides.otherAdmins ?? 1),
        update: jest.fn(),
      },
      companyUnit: { findUnique: jest.fn(), update: jest.fn() },
      companySubscription: {
        findFirst: jest
          .fn()
          .mockResolvedValue(overrides.currentSubscriptionId === null ? null : { id: overrides.currentSubscriptionId ?? 1, status: SubscriptionStatus.ACTIVE }),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      billingReturnRequest: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          if (overrides.createError) return Promise.reject(overrides.createError);
          return Promise.resolve({
            id: 70,
            ...data,
            approvedAmountInCents: null,
            status: BillingReturnRequestStatus.PENDING_REVIEW,
            reviewNotes: null,
            reviewedAt: null,
            createdAt: now,
            company: { name: 'Acme' },
            paymentAttempt: { subscriptionInvoiceId: 9, subscriptionInvoice: { invoiceNumber: 'INV-2026-1' } },
            billingRefund: null,
          });
        }),
        findUnique: jest.fn().mockResolvedValue(overrides.request === undefined ? null : overrides.request),
        updateMany: jest.fn().mockResolvedValue({ count: overrides.updateCount ?? 1 }),
        findFirst: jest.fn().mockResolvedValue(overrides.existingRequest ?? null),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const prisma = {
      ...tx,
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
      membership: { ...tx.membership, findMany: jest.fn().mockResolvedValue([]) },
      billingPaymentAttempt: { findMany: jest.fn().mockResolvedValue([]) },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      companyUnit: { ...tx.companyUnit, findMany: jest.fn().mockResolvedValue([]) },
    };
    const companies = { deactivateUnit: jest.fn() };
    const auditLogs = { record: jest.fn() };
    const targets = new BillingReturnTargetService({ persistence: prisma } as never, companies as never, auditLogs as never);
    const service = new WorkspaceReturnAndRefundService({ persistence: prisma } as never, targets);
    return { service, tx, prisma, companies };
  }

  beforeEach(() => jest.useFakeTimers().setSystemTime(now));
  afterEach(() => jest.useRealTimers());

  it('create stores PENDING_REVIEW with suggested amount from proration', async () => {
    const { service, tx } = createService();
    const item = await service.create(admin, dto);

    // 16 of 30 days left in the add-on period -> 16/30 of 10000.
    expect(tx.billingReturnRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ companyId: 10, requestedByUserId: admin.id, targetUserId: 3, targetUnitId: null, suggestedAmountInCents: 5333 }),
      }),
    );
    expect(item).toMatchObject({ id: 70, targetLabel: 'Ana', invoiceNo: 'INV-2026-1', status: BillingReturnRequestStatus.PENDING_REVIEW, refundStatus: null });
  });

  it('rejects SUPER_ADMIN', async () => {
    const { service, prisma } = createService();
    await expect(service.create({ ...admin, role: AppRole.SUPER_ADMIN }, dto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects non-admin member', async () => {
    const { service } = createService({ callerMembership: { role: MembershipRole.USER, status: MembershipStatus.ACTIVE } });
    await expect(service.create(admin, dto)).rejects.toThrow(new ForbiddenException('Only company admins can manage billing.'));
  });

  it('rejects payment of another company', async () => {
    const { service } = createService({ callerMembership: null });
    await expect(service.create(admin, dto)).rejects.toThrow(new NotFoundException('Payment not found.'));
  });

  it('rejects a removed admin like a stranger', async () => {
    const { service } = createService({ callerMembership: { role: MembershipRole.ADMIN, status: MembershipStatus.REMOVED } });
    await expect(service.create(admin, dto)).rejects.toThrow(new NotFoundException('Payment not found.'));
  });

  it('rejects non-PAID payment', async () => {
    const { service } = createService({ attempt: { status: BillingPaymentAttemptStatus.PENDING } });
    await expect(service.create(admin, dto)).rejects.toThrow(new BadRequestException('Only paid payments can be returned.'));
  });

  it('rejects fully refunded payment, ignoring failed refunds', async () => {
    const refunded = createService({ attempt: { refunds: [{ amountInCents: 10000, status: BillingRefundStatus.SUCCEEDED }] } });
    await expect(refunded.service.create(admin, dto)).rejects.toThrow(new BadRequestException('This payment has nothing left to refund.'));

    const failedOnly = createService({ attempt: { refunds: [{ amountInCents: 10000, status: BillingRefundStatus.FAILED }] } });
    await expect(failedOnly.service.create(admin, dto)).resolves.toMatchObject({ id: 70 });
  });

  it('rejects purpose/target mismatch', async () => {
    const { service } = createService();
    await expect(service.create(admin, { ...dto, targetType: BillingReturnTargetType.BRANCH, targetUnitId: 4 })).rejects.toThrow(
      new BadRequestException('This payment does not cover the selected item.'),
    );
  });

  it('rejects a missing user or unit id', async () => {
    const { service } = createService();
    await expect(service.create(admin, { ...dto, targetUserId: undefined })).rejects.toThrow(new BadRequestException('Select the user or branch to return.'));
  });

  it('maps unique-violation P2002 to Conflict', async () => {
    const createError = new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });
    const { service } = createService({ createError });
    await expect(service.create(admin, dto)).rejects.toThrow(new ConflictException('A return request for this item is already pending.'));
  });

  it('rejects last admin seat', async () => {
    const { service } = createService({
      targetMembership: { role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, user: { name: 'Boss' } },
      otherAdmins: 0,
    });
    await expect(service.create(admin, dto)).rejects.toThrow(new BadRequestException('Cannot remove the last company admin.'));
  });

  it('submitting does not remove the target', async () => {
    const { service, tx, companies } = createService();
    await service.create(admin, dto);
    expect(tx.membership.update).not.toHaveBeenCalled();
    expect(tx.companyUnit.update).not.toHaveBeenCalled();
    expect(tx.companySubscription.update).not.toHaveBeenCalled();
    expect(companies.deactivateUnit).not.toHaveBeenCalled();
  });

  it('rejects a second request on the same payment', async () => {
    const { service, tx } = createService({ existingRequest: { id: 69 } });
    await expect(service.create(admin, dto)).rejects.toThrow(new ConflictException('This payment already has a return request.'));
    expect(tx.billingReturnRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { billingPaymentAttemptId: 1, status: { in: [BillingReturnRequestStatus.PENDING_REVIEW, BillingReturnRequestStatus.APPROVED] } },
      }),
    );
    expect(tx.billingReturnRequest.create).not.toHaveBeenCalled();
  });

  it('rejects an add-on payment from a previous period', async () => {
    const { service } = createService({
      attempt: { companySubscription: { nextBillingAt: new Date('2026-07-01'), currentPeriodStartAt: new Date('2026-06-10T00:00:00.000Z') } },
    });
    await expect(service.create(admin, dto)).rejects.toThrow(new BadRequestException('This payment is outside the current billing period.'));
  });

  it('rejects a renewal payment for a subscription that is not the current one', async () => {
    const subscriptionDto = { paymentAttemptId: 1, targetType: BillingReturnTargetType.SUBSCRIPTION, reason: BillingRefundReason.OTHERS };
    const renewal = { purpose: BillingPaymentPurpose.RENEWAL, companySubscriptionId: 1 };
    const { service } = createService({ attempt: renewal, currentSubscriptionId: 2 });
    await expect(service.create(admin, subscriptionDto)).rejects.toThrow(new BadRequestException('This payment is outside the current billing period.'));

    const expired = createService({
      attempt: { ...renewal, subscriptionInvoice: { invoiceNumber: null, periodStartAt: new Date('2026-05-01'), periodEndAt: new Date('2026-06-01') } },
    });
    await expect(expired.service.create(admin, subscriptionDto)).rejects.toBeInstanceOf(BadRequestException);

    const current = createService({
      attempt: { ...renewal, subscriptionInvoice: { invoiceNumber: null, periodStartAt: new Date('2026-06-01'), periodEndAt: new Date('2026-07-01') } },
    });
    await expect(current.service.create(admin, subscriptionDto)).resolves.toMatchObject({ id: 70 });
  });

  it('rejects ADDITIONAL_COMPANY payments', async () => {
    const { service } = createService({ attempt: { purpose: BillingPaymentPurpose.ADDITIONAL_COMPANY } });
    await expect(
      service.create(admin, { paymentAttemptId: 1, targetType: BillingReturnTargetType.ADDITIONAL_COMPANY, reason: BillingRefundReason.OTHERS }),
    ).rejects.toThrow(new BadRequestException('This payment does not cover the selected item.'));
  });

  describe('cancel', () => {
    const pending = (overrides: Record<string, unknown> = {}) => ({
      id: 70,
      companyId: 10,
      targetType: BillingReturnTargetType.SUBSCRIPTION,
      targetUserId: null,
      targetUnitId: null,
      reason: BillingRefundReason.OTHERS,
      notes: null,
      suggestedAmountInCents: 100,
      approvedAmountInCents: null,
      status: BillingReturnRequestStatus.PENDING_REVIEW,
      reviewNotes: null,
      reviewedAt: null,
      createdAt: now,
      company: { name: 'Acme' },
      paymentAttempt: {
        purpose: BillingPaymentPurpose.ADDITIONAL_USER,
        amountInCents: 10000,
        confirmedAt: new Date('2026-06-01T00:00:00.000Z'),
        createdAt: new Date('2026-06-01T00:00:00.000Z'),
        subscriptionInvoiceId: 9,
        subscriptionInvoice: { invoiceNumber: null, periodStartAt: null, periodEndAt: null },
        companySubscription: { nextBillingAt: new Date('2026-07-01T00:00:00.000Z'), currentPeriodStartAt: null },
        refunds: [],
      },
      billingRefund: null,
      ...overrides,
    });

    it('withdraws its own company PENDING_REVIEW request', async () => {
      const { service, prisma } = createService({ request: pending() });
      const item = await service.cancel(admin, 70);
      expect(prisma.billingReturnRequest.updateMany).toHaveBeenCalledWith({
        where: { id: 70, status: BillingReturnRequestStatus.PENDING_REVIEW, reviewedAt: null },
        data: { status: BillingReturnRequestStatus.CANCELED },
      });
      expect(item).toMatchObject({ status: BillingReturnRequestStatus.CANCELED, targetLabel: 'Company subscription', invoiceNo: 'INV-9' });
    });

    it('hides another company request', async () => {
      const { service } = createService({ request: pending(), callerMembership: null });
      await expect(service.cancel(admin, 70)).rejects.toThrow(new NotFoundException('Return request not found.'));
    });

    it('rejects non-admin member', async () => {
      const { service } = createService({ request: pending(), callerMembership: { role: MembershipRole.USER, status: MembershipStatus.ACTIVE } });
      await expect(service.cancel(admin, 70)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects a request that is not PENDING_REVIEW', async () => {
      const { service, prisma } = createService({ request: pending({ status: BillingReturnRequestStatus.APPROVED }) });
      await expect(service.cancel(admin, 70)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.billingReturnRequest.updateMany).not.toHaveBeenCalled();
    });

    it('rejects a request a super admin is reviewing', async () => {
      // The reviewer's claim sets reviewedAt while status is still PENDING_REVIEW; the conditional update then matches nothing.
      const { service, prisma } = createService({ request: pending({ reviewedAt: now }), updateCount: 0 });
      await expect(service.cancel(admin, 70)).rejects.toThrow(new BadRequestException('Only pending return requests can be withdrawn.'));
      expect(prisma.billingReturnRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ reviewedAt: null }) }));
    });

    it('rejects when a reviewer acted first', async () => {
      const { service } = createService({ request: pending(), updateCount: 0 });
      await expect(service.cancel(admin, 70)).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  const requestRow = {
    companyId: 10,
    targetType: BillingReturnTargetType.USER,
    targetUserId: null,
    targetUnitId: null,
    reason: BillingRefundReason.OTHERS,
    notes: null,
    suggestedAmountInCents: 1,
    approvedAmountInCents: null,
    reviewNotes: null,
    reviewedAt: null,
    createdAt: now,
    company: { name: 'Acme' },
    paymentAttempt: {
      purpose: BillingPaymentPurpose.ADDITIONAL_USER,
      amountInCents: 10000,
      confirmedAt: new Date('2026-06-01T00:00:00.000Z'),
      createdAt: new Date('2026-06-01T00:00:00.000Z'),
      subscriptionInvoiceId: 9,
      subscriptionInvoice: { invoiceNumber: null, periodStartAt: null, periodEndAt: null },
      companySubscription: { nextBillingAt: new Date('2026-07-01T00:00:00.000Z'), currentPeriodStartAt: null },
      refunds: [],
    },
    billingRefund: null,
  };

  describe('findAll', () => {
    it('lists only companies where caller is active ADMIN', async () => {
      const { service, prisma } = createService();
      prisma.membership.findMany.mockResolvedValueOnce([{ companyId: 10, company: { name: 'Acme' } }]);
      await expect(service.findAll(admin)).resolves.toEqual({ requests: [], returnableItems: [] });

      expect(prisma.membership.findMany).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ where: { userId: admin.id, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE } }),
      );
      expect(prisma.billingReturnRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: { in: [10] } } }));
      expect(prisma.billingPaymentAttempt.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ companyId: { in: [10] }, status: BillingPaymentAttemptStatus.PAID }) }),
      );
    });

    it('findAll omits stale and already-requested payments', async () => {
      const { service, prisma } = createService();
      const base = {
        companyId: 10,
        purpose: BillingPaymentPurpose.ADDITIONAL_USER,
        amountInCents: 10000,
        confirmedAt: new Date('2026-06-01T00:00:00.000Z'),
        createdAt: new Date('2026-06-01T00:00:00.000Z'),
        subscriptionInvoiceId: 9,
        subscriptionInvoice: { invoiceNumber: null, periodStartAt: null, periodEndAt: null },
        companySubscriptionId: 1,
        companySubscription: { nextBillingAt: new Date('2026-07-01T00:00:00.000Z'), currentPeriodStartAt: null },
        refunds: [],
      };
      prisma.membership.findMany.mockResolvedValueOnce([{ companyId: 10, company: { name: 'Acme' } }]);
      prisma.companySubscription.findMany.mockResolvedValue([{ id: 2, companyId: 10 }]);
      prisma.billingReturnRequest.findMany.mockResolvedValue([
        { id: 1, billingPaymentAttemptId: 12, status: BillingReturnRequestStatus.PENDING_REVIEW, ...requestRow },
        { id: 2, billingPaymentAttemptId: 17, status: BillingReturnRequestStatus.REJECTED, ...requestRow },
      ]);
      prisma.billingPaymentAttempt.findMany.mockResolvedValue([
        { ...base, id: 11, companySubscriptionId: 2 },
        { ...base, id: 12, companySubscriptionId: 2 }, // already requested
        { ...base, id: 13, companySubscriptionId: 2, companySubscription: { ...base.companySubscription, currentPeriodStartAt: new Date('2026-06-10') } }, // previous period
        { ...base, id: 14, purpose: BillingPaymentPurpose.RENEWAL, companySubscriptionId: 1 }, // not the current subscription
        {
          ...base,
          id: 15,
          purpose: BillingPaymentPurpose.RENEWAL,
          companySubscriptionId: 2,
          subscriptionInvoice: { ...base.subscriptionInvoice, periodEndAt: new Date('2026-06-01') },
        }, // period ended
        { ...base, id: 16, purpose: BillingPaymentPurpose.RENEWAL, companySubscriptionId: 2 },
        { ...base, id: 17, companySubscriptionId: 2 }, // rejected request does not block
      ]);

      const { returnableItems } = await service.findAll(admin);
      expect(returnableItems.map((item) => item.paymentAttemptId)).toEqual([11, 16, 17]);
    });

    it('recomputes the suggested amount live for pending requests and keeps the stored one otherwise', async () => {
      const { service, prisma } = createService();
      prisma.membership.findMany.mockResolvedValueOnce([{ companyId: 10, company: { name: 'Acme' } }]);
      prisma.billingReturnRequest.findMany.mockResolvedValue([
        { id: 1, billingPaymentAttemptId: 12, status: BillingReturnRequestStatus.PENDING_REVIEW, ...requestRow, suggestedAmountInCents: 9999 },
        { id: 2, billingPaymentAttemptId: 13, status: BillingReturnRequestStatus.APPROVED, ...requestRow, suggestedAmountInCents: 9999 },
      ]);
      const { requests } = await service.findAll(admin);
      // 16 of 30 days left on a 10000 add-on paid 2026-06-01 with next billing 2026-07-01.
      expect(requests.map((item) => item.suggestedAmountInCents)).toEqual([5333, 9999]);
    });

    it('returns nothing when the caller administers no company', async () => {
      const { service, prisma } = createService();
      await expect(service.findAll(admin)).resolves.toEqual({ requests: [], returnableItems: [] });
      expect(prisma.billingPaymentAttempt.findMany).not.toHaveBeenCalled();
    });

    it('builds returnable items with targets and labels requests', async () => {
      const { service, prisma } = createService();
      prisma.membership.findMany
        .mockResolvedValueOnce([{ companyId: 10, company: { name: 'Acme' } }])
        .mockResolvedValueOnce([{ companyId: 10, user: { id: 3, name: 'Ana' } }]);
      prisma.billingPaymentAttempt.findMany.mockResolvedValue([
        {
          id: 1,
          companyId: 10,
          purpose: BillingPaymentPurpose.ADDITIONAL_USER,
          amountInCents: 10000,
          confirmedAt: new Date('2026-06-01T00:00:00.000Z'),
          createdAt: new Date('2026-06-01T00:00:00.000Z'),
          subscriptionInvoiceId: 9,
          subscriptionInvoice: { invoiceNumber: null, periodStartAt: null, periodEndAt: null },
          companySubscription: { nextBillingAt: new Date('2026-07-01T00:00:00.000Z') },
          refunds: [{ amountInCents: 2000, status: BillingRefundStatus.SUCCEEDED }],
        },
      ]);
      prisma.companyUnit.findMany.mockResolvedValue([{ id: 4, companyId: 10, name: 'Cebu', type: CompanyUnitType.BRANCH }]);

      const { returnableItems } = await service.findAll(admin);
      expect(returnableItems).toEqual([
        expect.objectContaining({
          companyName: 'Acme',
          invoiceNo: 'INV-9',
          refundableInCents: 8000,
          suggestedAmountInCents: 5333,
          targetType: BillingReturnTargetType.USER,
          targets: [{ id: 3, label: 'Ana' }],
        }),
      ]);
    });
  });
});
