import { BadRequestException, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { BillingRefundReason, BillingRefundStatus, BillingReturnRequestStatus, BillingReturnTargetType } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { MasterRefundRequestsService } from './master-refund-requests.service';

type RequestRow = Record<string, unknown>;

describe('MasterRefundRequestsService', () => {
  const superAdmin = { id: 1, role: AppRole.SUPER_ADMIN } as AuthUser;
  const now = new Date('2026-06-15T00:00:00.000Z');

  beforeEach(() => jest.spyOn(Logger.prototype, 'error').mockImplementation());
  afterEach(() => jest.restoreAllMocks());

  function createService(
    overrides: {
      refundPayment?: (onReserved: (refundId: number) => Promise<void>) => Promise<{ refundId: number }>;
      assertReturnable?: jest.Mock;
      removeTarget?: jest.Mock;
      request?: RequestRow;
    } = {},
  ) {
    // In-memory billing_return_requests row so tests can assert its final state.
    const row: RequestRow = {
      id: 70,
      companyId: 10,
      billingPaymentAttemptId: 1,
      targetType: BillingReturnTargetType.USER,
      targetUserId: 3,
      targetUnitId: null,
      reason: BillingRefundReason.REQUESTED_BY_CUSTOMER,
      notes: null,
      suggestedAmountInCents: 5333,
      approvedAmountInCents: null,
      status: BillingReturnRequestStatus.PENDING_REVIEW,
      reviewedByUserId: null,
      reviewedAt: null,
      reviewNotes: null,
      billingRefundId: null,
      createdAt: now,
      ...overrides.request,
    };
    const refunds = new Map<number, { status: BillingRefundStatus }>();
    const withIncludes = () => ({
      ...row,
      company: { name: 'Acme' },
      paymentAttempt: { subscriptionInvoiceId: 9, subscriptionInvoice: { invoiceNumber: 'INV-2026-1' } },
      billingRefund: row.billingRefundId ? (refunds.get(row.billingRefundId as number) ?? null) : null,
    });
    const matches = (where: Record<string, unknown>) => Object.entries(where).every(([key, value]) => row[key] === value);

    const prisma = {
      billingReturnRequest: {
        updateMany: jest.fn(({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          if (!matches(where)) return Promise.resolve({ count: 0 });
          Object.assign(row, data);
          return Promise.resolve({ count: 1 });
        }),
        update: jest.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve(Object.assign(row, data))),
        findUnique: jest.fn(({ where }: { where: { id: number } }) => Promise.resolve(where.id === row.id ? withIncludes() : null)),
        findUniqueOrThrow: jest.fn(() => Promise.resolve(withIncludes())),
        findMany: jest.fn(() => Promise.resolve([withIncludes()])),
      },
      billingRefund: { findUnique: jest.fn(({ where }: { where: { id: number } }) => Promise.resolve(refunds.get(where.id) ?? null)) },
      user: { findMany: jest.fn().mockResolvedValue([{ id: 3, name: 'Ana' }]) },
      companyUnit: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const refundPayment = jest.fn(
      (_user: AuthUser, _companyId: number, _attemptId: number, _dto: unknown, options: { onReserved: (refundId: number) => Promise<void> }) =>
        overrides.refundPayment
          ? overrides.refundPayment(options.onReserved)
          : (async () => {
              refunds.set(55, { status: BillingRefundStatus.SUCCEEDED });
              await options.onReserved(55);
              return { refundId: 55 };
            })(),
    );
    const targets = {
      assertReturnable: overrides.assertReturnable ?? jest.fn().mockResolvedValue({ label: 'Ana' }),
      removeTarget: overrides.removeTarget ?? jest.fn().mockResolvedValue(undefined),
    };
    const auditLogs = { record: jest.fn().mockResolvedValue(undefined) };

    const service = new MasterRefundRequestsService({ persistence: prisma } as never, targets as never, { refundPayment } as never, auditLogs as never);
    return { service, prisma, row, refunds, refundPayment, targets, auditLogs };
  }

  it('lists requests newest first across companies with target labels', async () => {
    const { service, prisma } = createService();
    const items = await service.list(BillingReturnRequestStatus.PENDING_REVIEW);
    expect(prisma.billingReturnRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: BillingReturnRequestStatus.PENDING_REVIEW }, orderBy: { createdAt: 'desc' }, take: 500 }),
    );
    expect(items).toEqual([expect.objectContaining({ id: 70, companyName: 'Acme', targetLabel: 'Ana', invoiceNo: 'INV-2026-1' })]);
  });

  it('approve refunds edited amount, links refund, removes target', async () => {
    const { service, row, refundPayment, targets, auditLogs } = createService();
    const item = await service.approve(superAdmin, 70, { amountInCents: 4000, reviewNotes: 'ok' });

    expect(refundPayment).toHaveBeenCalledWith(
      superAdmin,
      10,
      1,
      { amountInCents: 4000, reason: BillingRefundReason.REQUESTED_BY_CUSTOMER, notes: 'ok' },
      { onReserved: expect.any(Function) },
    );
    expect(row).toMatchObject({
      status: BillingReturnRequestStatus.APPROVED,
      approvedAmountInCents: 4000,
      billingRefundId: 55,
      reviewNotes: 'ok',
      reviewedByUserId: superAdmin.id,
    });
    expect(row.reviewedAt).toBeInstanceOf(Date);
    expect(targets.removeTarget).toHaveBeenCalledTimes(1);
    expect(targets.removeTarget).toHaveBeenCalledWith(superAdmin, {
      companyId: 10,
      targetType: BillingReturnTargetType.USER,
      targetUserId: 3,
      targetUnitId: null,
    });
    expect(auditLogs.record).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: 'BillingReturnRequest',
        entityId: 70,
        companyId: 10,
        metadata: expect.objectContaining({ module: 'Refund Requests' }),
      }),
    );
    expect(item).toMatchObject({
      id: 70,
      status: BillingReturnRequestStatus.APPROVED,
      approvedAmountInCents: 4000,
      refundStatus: BillingRefundStatus.SUCCEEDED,
    });
  });

  it('approve with amount over refundable leaves request PENDING_REVIEW and does not remove target', async () => {
    const { service, row, targets } = createService({
      refundPayment: () => Promise.reject(new BadRequestException('Refund exceeds the refundable balance of 4000 centavos.')),
    });
    await expect(service.approve(superAdmin, 70, { amountInCents: 9000 })).rejects.toBeInstanceOf(BadRequestException);
    expect(row).toMatchObject({ status: BillingReturnRequestStatus.PENDING_REVIEW, reviewedAt: null, reviewedByUserId: null, billingRefundId: null });
    expect(targets.removeTarget).not.toHaveBeenCalled();
  });

  it('approve rejected by PayMongo after reservation reverts the request link', async () => {
    const { service, row, targets } = createService({
      refundPayment: async (onReserved) => {
        await onReserved(55);
        throw new BadRequestException('Payment is no longer refundable');
      },
    });
    await expect(service.approve(superAdmin, 70, { amountInCents: 4000, reviewNotes: 'ok' })).rejects.toBeInstanceOf(BadRequestException);
    expect(row).toMatchObject({
      status: BillingReturnRequestStatus.PENDING_REVIEW,
      billingRefundId: null,
      approvedAmountInCents: null,
      reviewedAt: null,
      reviewedByUserId: null,
    });
    expect(targets.removeTarget).not.toHaveBeenCalled();
  });

  it('approve when target already gone throws 400 before refundPayment is called', async () => {
    const assertReturnable = jest.fn().mockRejectedValue(new BadRequestException('Cannot remove the last company admin.'));
    const { service, row, refundPayment } = createService({ assertReturnable });
    await expect(service.approve(superAdmin, 70, { amountInCents: 4000 })).rejects.toBeInstanceOf(BadRequestException);
    expect(refundPayment).not.toHaveBeenCalled();
    expect(row).toMatchObject({ status: BillingReturnRequestStatus.PENDING_REVIEW, reviewedAt: null, reviewedByUserId: null });
  });

  it('approve when target was removed releases the claim and rethrows not-found', async () => {
    const assertReturnable = jest.fn().mockRejectedValue(new NotFoundException('User is not a member of this company.'));
    const { service, row, refundPayment } = createService({ assertReturnable });
    await expect(service.approve(superAdmin, 70, { amountInCents: 4000 })).rejects.toBeInstanceOf(NotFoundException);
    expect(refundPayment).not.toHaveBeenCalled();
    expect(row).toMatchObject({ reviewedAt: null });
  });

  it('approve when PayMongo outcome unknown -> APPROVED, target removed, refundStatus PENDING', async () => {
    const created = createService({
      refundPayment: async (onReserved) => {
        created.refunds.set(55, { status: BillingRefundStatus.PENDING });
        await onReserved(55);
        throw new InternalServerErrorException('Refund status is unknown; it will update when PayMongo confirms.');
      },
    });
    const item = await created.service.approve(superAdmin, 70, { amountInCents: 4000 });
    expect(created.row).toMatchObject({ status: BillingReturnRequestStatus.APPROVED, billingRefundId: 55 });
    expect(created.targets.removeTarget).toHaveBeenCalledTimes(1);
    expect(item).toMatchObject({ status: BillingReturnRequestStatus.APPROVED, refundStatus: BillingRefundStatus.PENDING });
  });

  it('approve twice -> second call 400 (not PENDING_REVIEW)', async () => {
    const { service, refundPayment } = createService();
    await service.approve(superAdmin, 70, { amountInCents: 4000 });
    await expect(service.approve(superAdmin, 70, { amountInCents: 4000 })).rejects.toThrow(
      new BadRequestException('This request is no longer pending review.'),
    );
    expect(refundPayment).toHaveBeenCalledTimes(1);
  });

  it('approve while another reviewer holds the claim -> 400 without refunding', async () => {
    const { service, refundPayment } = createService({ request: { reviewedAt: now, reviewedByUserId: 2 } });
    await expect(service.approve(superAdmin, 70, { amountInCents: 4000 })).rejects.toThrow(
      new BadRequestException('This request is no longer pending review.'),
    );
    expect(refundPayment).not.toHaveBeenCalled();
  });

  it('approve reverts when the refund is marked FAILED and an ISE is thrown', async () => {
    const created = createService({
      refundPayment: async (onReserved) => {
        created.refunds.set(55, { status: BillingRefundStatus.PENDING });
        await onReserved(55);
        // e.g. PAYMONGO_SECRET_KEY missing during the payment-intent lookup: refundPayment marks the row FAILED, then rethrows.
        created.refunds.set(55, { status: BillingRefundStatus.FAILED });
        throw new InternalServerErrorException('PAYMONGO_SECRET_KEY is not configured.');
      },
    });
    await expect(created.service.approve(superAdmin, 70, { amountInCents: 4000 })).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(created.row).toMatchObject({
      status: BillingReturnRequestStatus.PENDING_REVIEW,
      billingRefundId: null,
      approvedAmountInCents: null,
      reviewedAt: null,
      reviewedByUserId: null,
    });
    expect(created.targets.removeTarget).not.toHaveBeenCalled();
  });

  it('approve reverts when a non-HTTP error follows a FAILED refund', async () => {
    const created = createService({
      refundPayment: async (onReserved) => {
        created.refunds.set(55, { status: BillingRefundStatus.PENDING });
        await onReserved(55);
        created.refunds.set(55, { status: BillingRefundStatus.FAILED });
        throw new TypeError('fetch failed');
      },
    });
    await expect(created.service.approve(superAdmin, 70, { amountInCents: 4000 })).rejects.toBeInstanceOf(TypeError);
    expect(created.row).toMatchObject({ status: BillingReturnRequestStatus.PENDING_REVIEW, billingRefundId: null, reviewedAt: null });
    expect(created.targets.removeTarget).not.toHaveBeenCalled();
  });

  it('approve releases the claim when an error is thrown before the refund was reserved', async () => {
    const { service, row, targets } = createService({ refundPayment: () => Promise.reject(new TypeError('connection reset')) });
    await expect(service.approve(superAdmin, 70, { amountInCents: 4000 })).rejects.toBeInstanceOf(TypeError);
    expect(row).toMatchObject({ status: BillingReturnRequestStatus.PENDING_REVIEW, reviewedAt: null, reviewedByUserId: null });
    expect(targets.removeTarget).not.toHaveBeenCalled();
  });

  it('approve keeps the claim when a non-HTTP error follows a still-PENDING refund', async () => {
    const created = createService({
      refundPayment: async (onReserved) => {
        created.refunds.set(55, { status: BillingRefundStatus.PENDING });
        await onReserved(55);
        throw new Error('db write failed after PayMongo');
      },
    });
    await expect(created.service.approve(superAdmin, 70, { amountInCents: 4000 })).rejects.toThrow('db write failed after PayMongo');
    expect(created.row).toMatchObject({ status: BillingReturnRequestStatus.APPROVED, billingRefundId: 55, reviewedByUserId: superAdmin.id });
    expect(created.targets.removeTarget).not.toHaveBeenCalled();
  });

  it('approve does not remove the last admin when the re-check fails after the refund', async () => {
    const assertReturnable = jest
      .fn()
      .mockResolvedValueOnce({ label: 'Ana' })
      .mockRejectedValueOnce(new BadRequestException('Cannot remove the last company admin.'));
    const { service, row, targets } = createService({ assertReturnable });
    await expect(service.approve(superAdmin, 70, { amountInCents: 4000 })).rejects.toThrow(
      new InternalServerErrorException('Refund issued but the item could not be removed; remove it manually.'),
    );
    expect(assertReturnable).toHaveBeenCalledTimes(2);
    expect(targets.removeTarget).not.toHaveBeenCalled();
    expect(row).toMatchObject({ status: BillingReturnRequestStatus.APPROVED, billingRefundId: 55 });
    expect(Logger.prototype.error).toHaveBeenCalled();
  });

  it('approve keeps APPROVED and asks for manual removal when removeTarget fails after the refund', async () => {
    const removeTarget = jest.fn().mockRejectedValue(new Error('db down'));
    const { service, row } = createService({ removeTarget });
    await expect(service.approve(superAdmin, 70, { amountInCents: 4000 })).rejects.toThrow(
      new InternalServerErrorException('Refund issued but the item could not be removed; remove it manually.'),
    );
    expect(row).toMatchObject({ status: BillingReturnRequestStatus.APPROVED, billingRefundId: 55 });
    expect(Logger.prototype.error).toHaveBeenCalled();
  });

  it('reject requires reviewNotes, sets REJECTED, never calls refundPayment/removeTarget', async () => {
    const { service, row, refundPayment, targets } = createService();
    const item = await service.reject(superAdmin, 70, { reviewNotes: 'Outside policy' });
    expect(row).toMatchObject({ status: BillingReturnRequestStatus.REJECTED, reviewNotes: 'Outside policy', reviewedByUserId: superAdmin.id });
    expect(item).toMatchObject({ status: BillingReturnRequestStatus.REJECTED, reviewNotes: 'Outside policy' });
    expect(refundPayment).not.toHaveBeenCalled();
    expect(targets.removeTarget).not.toHaveBeenCalled();

    await expect(service.reject(superAdmin, 70, { reviewNotes: 'again' })).rejects.toThrow(
      new BadRequestException('This request is no longer pending review.'),
    );
  });
});
