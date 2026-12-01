import { BadRequestException, ForbiddenException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { BillingPaymentAttemptStatus, BillingRefundReason, BillingRefundStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BillingRefundService } from './billing-refund.service';
import { PaymongoRequestException } from './paymongo.service';

type Refund = { amountInCents: number; status: BillingRefundStatus };

describe('BillingRefundService', () => {
  const superAdmin = { id: 7, role: AppRole.SUPER_ADMIN } as AuthUser;
  const dto = { amountInCents: 5000, reason: BillingRefundReason.REQUESTED_BY_CUSTOMER };

  function createService(
    overrides: {
      attempt?: Record<string, unknown> | null;
      refunds?: Refund[];
      createRefund?: jest.Mock;
      retrievePaymentIntent?: jest.Mock;
      matchedRefunds?: Array<{ id: number; externalRefundId: string | null }>;
    } = {},
  ) {
    const attempt =
      overrides.attempt === null
        ? null
        : {
            id: 1,
            companyId: 1,
            status: BillingPaymentAttemptStatus.PAID,
            amountInCents: 10000,
            currency: 'PHP',
            externalPaymentId: 'pay_1',
            externalPaymentIntentId: null,
            refunds: overrides.refunds ?? [],
            ...overrides.attempt,
          };

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 1 }]),
      billingPaymentAttempt: { findUnique: jest.fn().mockResolvedValue(attempt) },
      billingRefund: { create: jest.fn().mockResolvedValue({ id: 55 }) },
    };

    const matchedRefunds = overrides.matchedRefunds ?? [];
    const prisma = {
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
      billingRefund: {
        update: jest.fn().mockResolvedValue({}),
        findUnique: jest.fn(({ where }: { where: { id?: number; externalRefundId?: string } }) =>
          Promise.resolve(
            matchedRefunds.find((row) => (where.id !== undefined ? row.id === where.id : row.externalRefundId === where.externalRefundId)) ?? null,
          ),
        ),
      },
    };

    const paymongo = {
      createRefund: overrides.createRefund ?? jest.fn().mockResolvedValue({ data: { id: 'ref_1', attributes: { status: 'succeeded' } } }),
      retrievePaymentIntent: overrides.retrievePaymentIntent ?? jest.fn(),
    };

    const service = new BillingRefundService({ persistence: prisma } as never, paymongo as never);
    return { service, prisma, tx, paymongo };
  }

  it('refuses non-super-admin', async () => {
    const { service, paymongo } = createService();
    await expect(service.refundPayment({ id: 7, role: AppRole.ADMIN } as AuthUser, 1, 1, dto)).rejects.toBeInstanceOf(ForbiddenException);
    expect(paymongo.createRefund).not.toHaveBeenCalled();
  });

  it('rejects a payment from another company', async () => {
    const { service } = createService({ attempt: { companyId: 2 } });
    await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects unpaid payment', async () => {
    const { service } = createService({ attempt: { status: BillingPaymentAttemptStatus.FAILED } });
    await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('locks the payment attempt row before reading the balance', async () => {
    const { service, tx } = createService();
    await service.refundPayment(superAdmin, 1, 1, dto);
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.billingPaymentAttempt.findUnique.mock.invocationCallOrder[0]);
  });

  it('rejects a second refund that would exceed the remaining balance', async () => {
    const { service, tx, paymongo } = createService({ refunds: [{ amountInCents: 6000, status: BillingRefundStatus.PENDING }] });
    await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toThrow('Refund exceeds the refundable balance of 4000 centavos.');
    expect(tx.billingRefund.create).not.toHaveBeenCalled();
    expect(paymongo.createRefund).not.toHaveBeenCalled();
  });

  it('ignores FAILED refunds when computing balance', async () => {
    const { service, paymongo } = createService({ refunds: [{ amountInCents: 6000, status: BillingRefundStatus.FAILED }] });
    await service.refundPayment(superAdmin, 1, 1, { ...dto, amountInCents: 10000 });
    expect(paymongo.createRefund).toHaveBeenCalledWith(expect.objectContaining({ amountInCents: 10000 }));
  });

  it('uses externalPaymentId and stores provider id + SUCCEEDED', async () => {
    const { service, tx, prisma, paymongo } = createService();
    await service.refundPayment(superAdmin, 1, 1, { ...dto, notes: 'dup charge' });

    expect(tx.billingRefund.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        companyId: 1,
        billingPaymentAttemptId: 1,
        requestedByUserId: 7,
        amountInCents: 5000,
        currency: 'PHP',
        status: BillingRefundStatus.PENDING,
      }),
    });
    expect(paymongo.retrievePaymentIntent).not.toHaveBeenCalled();
    expect(paymongo.createRefund).toHaveBeenCalledWith({
      paymentId: 'pay_1',
      amountInCents: 5000,
      reason: 'requested_by_customer',
      notes: 'dup charge',
      metadata: { billing_refund_id: '55', company_id: '1' },
    });
    expect(prisma.billingRefund.update).toHaveBeenCalledWith({
      where: { id: 55 },
      data: expect.objectContaining({ externalRefundId: 'ref_1', status: 'SUCCEEDED' }),
    });
  });

  it('resolves payment id from the payment intent', async () => {
    const retrievePaymentIntent = jest.fn().mockResolvedValue({ data: { attributes: { payments: [{ id: 'pay_9' }] } } });
    const { service, paymongo } = createService({ attempt: { externalPaymentId: null, externalPaymentIntentId: 'pi_1' }, retrievePaymentIntent });
    await service.refundPayment(superAdmin, 1, 1, dto);
    expect(retrievePaymentIntent).toHaveBeenCalledWith('pi_1');
    expect(paymongo.createRefund).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay_9' }));
  });

  it('fails cleanly when no PayMongo payment exists', async () => {
    const { service, prisma, paymongo } = createService({ attempt: { externalPaymentId: null, externalPaymentIntentId: null } });
    await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toThrow(
      new BadRequestException('No PayMongo payment is linked to this record, so it cannot be refunded here.'),
    );
    expect(prisma.billingRefund.update).toHaveBeenCalledWith({
      where: { id: 55 },
      data: expect.objectContaining({ status: BillingRefundStatus.FAILED, failureMessage: expect.any(String) }),
    });
    expect(paymongo.createRefund).not.toHaveBeenCalled();
  });

  it('marks refund FAILED when the payment intent lookup fails, without calling createRefund', async () => {
    const retrievePaymentIntent = jest.fn().mockRejectedValue(new PaymongoRequestException('No such payment intent', {} as never));
    const { service, prisma, paymongo } = createService({ attempt: { externalPaymentId: null, externalPaymentIntentId: 'pi_1' }, retrievePaymentIntent });
    await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toThrow(new BadRequestException('No such payment intent'));
    expect(prisma.billingRefund.update).toHaveBeenCalledWith({ where: { id: 55 }, data: { status: 'FAILED', failureMessage: 'No such payment intent' } });
    expect(paymongo.createRefund).not.toHaveBeenCalled();
  });

  it('marks refund FAILED and frees the balance when PayMongo errors', async () => {
    const createRefund = jest.fn().mockRejectedValue(new PaymongoRequestException('Payment is no longer refundable', {} as never));
    const { service, prisma } = createService({ createRefund });
    const error = await service.refundPayment(superAdmin, 1, 1, dto).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe('Payment is no longer refundable');
    expect(prisma.billingRefund.update).toHaveBeenCalledWith({
      where: { id: 55 },
      data: { status: 'FAILED', failureMessage: 'Payment is no longer refundable' },
    });
  });

  it('leaves refund PENDING when PayMongo call fails with a non-provider error', async () => {
    const createRefund = jest.fn().mockRejectedValue(new TypeError('fetch failed'));
    const { service, prisma } = createService({ createRefund });
    await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toThrow(
      new InternalServerErrorException('Refund status is unknown; it will update when PayMongo confirms.'),
    );
    expect(prisma.billingRefund.update).not.toHaveBeenCalled();
  });

  it('applyProviderRefundUpdate maps succeeded/failed by externalRefundId', async () => {
    const { service, prisma } = createService({ matchedRefunds: [{ id: 55, externalRefundId: 'ref_1' }] });

    await expect(service.applyProviderRefundUpdate({ id: 'ref_1', status: 'succeeded', payload: {} })).resolves.toBe(true);
    expect(prisma.billingRefund.update).toHaveBeenLastCalledWith({
      where: { id: 55 },
      data: { externalRefundId: 'ref_1', status: 'SUCCEEDED', rawProviderPayload: {} },
    });

    await service.applyProviderRefundUpdate({ id: 'ref_1', status: 'failed', payload: {} });
    expect(prisma.billingRefund.update).toHaveBeenLastCalledWith({ where: { id: 55 }, data: expect.objectContaining({ status: 'FAILED' }) });

    await service.applyProviderRefundUpdate({ id: 'ref_1', status: 'pending', payload: {} });
    expect(prisma.billingRefund.update).toHaveBeenLastCalledWith({ where: { id: 55 }, data: expect.objectContaining({ status: 'PENDING' }) });

    prisma.billingRefund.update.mockClear();
    await expect(service.applyProviderRefundUpdate({ id: 'ref_unknown', status: 'succeeded', payload: {} })).resolves.toBe(false);
    expect(prisma.billingRefund.update).not.toHaveBeenCalled();
  });

  it('applyProviderRefundUpdate falls back to metadata billing_refund_id', async () => {
    const { service, prisma } = createService({ matchedRefunds: [{ id: 55, externalRefundId: null }] });
    const resource = { id: 'ref_2', attributes: { status: 'succeeded', metadata: { billing_refund_id: '55' } } };

    await expect(service.applyProviderRefundUpdate({ id: 'ref_2', status: 'succeeded', payload: resource })).resolves.toBe(true);
    expect(prisma.billingRefund.update).toHaveBeenLastCalledWith({
      where: { id: 55 },
      data: { externalRefundId: 'ref_2', status: 'SUCCEEDED', rawProviderPayload: resource },
    });

    // payload given as the attributes object only
    await expect(service.applyProviderRefundUpdate({ id: 'ref_2', status: 'failed', payload: resource.attributes })).resolves.toBe(true);
    expect(prisma.billingRefund.update).toHaveBeenLastCalledWith({
      where: { id: 55 },
      data: expect.objectContaining({ externalRefundId: 'ref_2', status: 'FAILED' }),
    });

    await expect(
      service.applyProviderRefundUpdate({ id: 'ref_3', status: 'succeeded', payload: { attributes: { metadata: { billing_refund_id: '999' } } } }),
    ).resolves.toBe(false);
  });
});
