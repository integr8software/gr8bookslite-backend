import { BadRequestException, ForbiddenException, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { BillingPaymentAttemptStatus, BillingRefundReason, BillingRefundStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BillingRefundService } from './billing-refund.service';
import { PaymongoRequestException } from './paymongo.service';

type Refund = { amountInCents: number; status: BillingRefundStatus };
type Row = { id: number; externalRefundId: string | null; status: BillingRefundStatus; [key: string]: unknown };

describe('BillingRefundService', () => {
  const superAdmin = { id: 7, role: AppRole.SUPER_ADMIN } as AuthUser;
  const dto = { amountInCents: 5000, reason: BillingRefundReason.REQUESTED_BY_CUSTOMER };

  // The unknown-outcome path logs an error by design; keep jest output clean.
  beforeEach(() => jest.spyOn(Logger.prototype, 'error').mockImplementation());
  afterEach(() => jest.restoreAllMocks());

  function createService(
    overrides: {
      attempt?: Record<string, unknown> | null;
      refunds?: Refund[];
      createRefund?: jest.Mock;
      retrievePaymentIntent?: jest.Mock;
      rows?: Row[];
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

    // In-memory billing_refunds table so tests can assert the final row state.
    const rows: Row[] = overrides.rows ?? [];
    const matches = (row: Row, where: Record<string, unknown>) => Object.entries(where).every(([key, value]) => row[key] === value);

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 1 }]),
      billingPaymentAttempt: { findUnique: jest.fn().mockResolvedValue(attempt) },
      billingRefund: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          const row = { ...data, id: 55, externalRefundId: null, status: BillingRefundStatus.PENDING };
          rows.push(row);
          return Promise.resolve(row);
        }),
      },
    };

    const prisma = {
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
      billingRefund: {
        findUnique: jest.fn(({ where }: { where: Record<string, unknown> }) => Promise.resolve(rows.find((row) => matches(row, where)) ?? null)),
        update: jest.fn(({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          const row = rows.find((candidate) => matches(candidate, where));
          return Promise.resolve(row && Object.assign(row, data));
        }),
        updateMany: jest.fn(({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          const hits = rows.filter((row) => matches(row, where));
          hits.forEach((row) => Object.assign(row, data));
          return Promise.resolve({ count: hits.length });
        }),
      },
    };

    const paymongo = {
      createRefund: overrides.createRefund ?? jest.fn().mockResolvedValue({ data: { id: 'ref_1', attributes: { status: 'succeeded' } } }),
      retrievePaymentIntent: overrides.retrievePaymentIntent ?? jest.fn(),
    };

    const service = new BillingRefundService({ persistence: prisma } as never, paymongo as never);
    return { service, prisma, tx, paymongo, rows };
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
    const { service, tx, paymongo, rows } = createService();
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
    expect(rows[0]).toMatchObject({ externalRefundId: 'ref_1', status: 'SUCCEEDED', rawProviderPayload: { data: { id: 'ref_1' } } });
  });

  it('refundPayment calls onReserved with the reserved refund id before createRefund', async () => {
    const retrievePaymentIntent = jest.fn().mockResolvedValue({ data: { attributes: { payments: [{ id: 'pay_9' }] } } });
    const { service, prisma, paymongo } = createService({ attempt: { externalPaymentId: null, externalPaymentIntentId: 'pi_1' }, retrievePaymentIntent });
    const onReserved = jest.fn().mockResolvedValue(undefined);

    await expect(service.refundPayment(superAdmin, 1, 1, dto, { onReserved })).resolves.toEqual({ refundId: 55 });

    expect(onReserved).toHaveBeenCalledWith(55);
    const reservedAt = onReserved.mock.invocationCallOrder[0];
    expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(reservedAt);
    expect(reservedAt).toBeLessThan(retrievePaymentIntent.mock.invocationCallOrder[0]);
    expect(reservedAt).toBeLessThan(paymongo.createRefund.mock.invocationCallOrder[0]);
  });

  it('releases the reservation and skips PayMongo when onReserved fails', async () => {
    const { service, rows, paymongo } = createService();
    const onReserved = jest.fn().mockRejectedValue(new Error('link failed'));
    await expect(service.refundPayment(superAdmin, 1, 1, dto, { onReserved })).rejects.toThrow('link failed');
    expect(rows[0]).toMatchObject({ status: 'FAILED', failureMessage: 'link failed' });
    expect(paymongo.createRefund).not.toHaveBeenCalled();
  });

  it('post-call update does not overwrite a status the webhook already finalized', async () => {
    let rowsRef: Row[] = [];
    const createRefund = jest.fn(() => {
      // Webhook lands between PayMongo accepting the refund and our post-call write.
      Object.assign(rowsRef[0], { externalRefundId: 'ref_1', status: BillingRefundStatus.SUCCEEDED });
      return Promise.resolve({ data: { id: 'ref_1', attributes: { status: 'pending' } } });
    });
    const { service, rows } = createService({ createRefund });
    rowsRef = rows;
    await service.refundPayment(superAdmin, 1, 1, dto);
    expect(rows[0]).toMatchObject({ externalRefundId: 'ref_1', status: 'SUCCEEDED' });
  });

  it('resolves payment id from the payment intent', async () => {
    const retrievePaymentIntent = jest.fn().mockResolvedValue({ data: { attributes: { payments: [{ id: 'pay_9' }] } } });
    const { service, paymongo } = createService({ attempt: { externalPaymentId: null, externalPaymentIntentId: 'pi_1' }, retrievePaymentIntent });
    await service.refundPayment(superAdmin, 1, 1, dto);
    expect(retrievePaymentIntent).toHaveBeenCalledWith('pi_1');
    expect(paymongo.createRefund).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay_9' }));
  });

  it('fails cleanly when no PayMongo payment exists', async () => {
    const { service, rows, paymongo } = createService({ attempt: { externalPaymentId: null, externalPaymentIntentId: null } });
    await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toThrow(
      new BadRequestException('No PayMongo payment is linked to this record, so it cannot be refunded here.'),
    );
    expect(rows[0]).toMatchObject({ status: 'FAILED', failureMessage: 'No PayMongo payment is linked to this record, so it cannot be refunded here.' });
    expect(paymongo.createRefund).not.toHaveBeenCalled();
  });

  it('marks refund FAILED when the payment intent lookup fails, without calling createRefund', async () => {
    const retrievePaymentIntent = jest.fn().mockRejectedValue(new PaymongoRequestException('No such payment intent', { status: 404 } as never));
    const { service, rows, paymongo } = createService({ attempt: { externalPaymentId: null, externalPaymentIntentId: 'pi_1' }, retrievePaymentIntent });
    await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toThrow(new BadRequestException('No such payment intent'));
    expect(rows[0]).toMatchObject({ status: 'FAILED', failureMessage: 'No such payment intent' });
    expect(paymongo.createRefund).not.toHaveBeenCalled();
  });

  it('marks refund FAILED and frees the balance when PayMongo errors', async () => {
    const createRefund = jest.fn().mockRejectedValue(new PaymongoRequestException('Payment is no longer refundable', { status: 400 } as never));
    const { service, rows } = createService({ createRefund });
    const error = await service.refundPayment(superAdmin, 1, 1, dto).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe('Payment is no longer refundable');
    expect(rows[0]).toMatchObject({ status: 'FAILED', failureMessage: 'Payment is no longer refundable' });
  });

  it('treats PayMongo 5xx as unknown and keeps refund PENDING', async () => {
    for (const context of [{ status: 502 }, { status: 504 }, {}]) {
      const createRefund = jest.fn().mockRejectedValue(new PaymongoRequestException('Bad gateway', context as never));
      const { service, rows } = createService({ createRefund });
      await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toThrow(
        new InternalServerErrorException('Refund status is unknown; it will update when PayMongo confirms.'),
      );
      expect(rows[0]).toMatchObject({ status: 'PENDING' });
      expect(rows[0].failureMessage).toBeUndefined();
    }
  });

  it('markFailed does not overwrite a finalized refund', async () => {
    let rowsRef: Row[] = [];
    const createRefund = jest.fn(() => {
      // A webhook settles the row before the 4xx response is handled.
      Object.assign(rowsRef[0], { externalRefundId: 'ref_1', status: BillingRefundStatus.SUCCEEDED });
      return Promise.reject(new PaymongoRequestException('Refund already exists', { status: 400 } as never));
    });
    const { service, rows } = createService({ createRefund });
    rowsRef = rows;
    await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toBeInstanceOf(BadRequestException);
    expect(rows[0]).toMatchObject({ status: 'SUCCEEDED' });
    expect(rows[0].failureMessage).toBeUndefined();
  });

  it('leaves refund PENDING when PayMongo call fails with a non-provider error', async () => {
    const createRefund = jest.fn().mockRejectedValue(new TypeError('fetch failed'));
    const { service, rows } = createService({ createRefund });
    await expect(service.refundPayment(superAdmin, 1, 1, dto)).rejects.toThrow(
      new InternalServerErrorException('Refund status is unknown; it will update when PayMongo confirms.'),
    );
    expect(rows[0]).toMatchObject({ status: 'PENDING', externalRefundId: null });
  });

  it('applyProviderRefundUpdate maps succeeded/failed by externalRefundId', async () => {
    const pending = (id: number, externalRefundId: string): Row => ({ id, externalRefundId, status: BillingRefundStatus.PENDING });
    const { service, rows } = createService({ rows: [pending(55, 'ref_1'), pending(56, 'ref_2'), pending(57, 'ref_3')] });

    await expect(service.applyProviderRefundUpdate({ id: 'ref_1', status: 'succeeded', payload: { a: 1 } })).resolves.toBe(true);
    await expect(service.applyProviderRefundUpdate({ id: 'ref_2', status: 'failed', payload: {} })).resolves.toBe(true);
    await expect(service.applyProviderRefundUpdate({ id: 'ref_3', status: 'processing', payload: {} })).resolves.toBe(true);
    expect(rows.map((row) => row.status)).toEqual(['SUCCEEDED', 'FAILED', 'PENDING']);
    expect(rows[0].rawProviderPayload).toEqual({ a: 1 });

    await expect(service.applyProviderRefundUpdate({ id: 'ref_unknown', status: 'succeeded', payload: {} })).resolves.toBe(false);
  });

  it('does not regress SUCCEEDED to PENDING on a late pending webhook', async () => {
    const { service, rows } = createService({ rows: [{ id: 55, externalRefundId: 'ref_1', status: BillingRefundStatus.SUCCEEDED }] });
    await expect(service.applyProviderRefundUpdate({ id: 'ref_1', status: 'pending', payload: {} })).resolves.toBe(true);
    await service.applyProviderRefundUpdate({ id: 'ref_1', status: 'failed', payload: {} });
    expect(rows[0].status).toBe('SUCCEEDED');
  });

  it('applyProviderRefundUpdate falls back to metadata billing_refund_id', async () => {
    const { service, rows } = createService({ rows: [{ id: 55, externalRefundId: null, status: BillingRefundStatus.PENDING }] });
    const resource = { id: 'ref_2', attributes: { status: 'succeeded', metadata: { billing_refund_id: '55' } } };

    await expect(service.applyProviderRefundUpdate({ id: 'ref_2', status: 'succeeded', payload: resource })).resolves.toBe(true);
    expect(rows[0]).toMatchObject({ externalRefundId: 'ref_2', status: 'SUCCEEDED', rawProviderPayload: resource });

    // payload given as the attributes object only, for a row that is already terminal: link it, keep its status
    const terminal = createService({ rows: [{ id: 55, externalRefundId: null, status: BillingRefundStatus.FAILED }] });
    await expect(terminal.service.applyProviderRefundUpdate({ id: 'ref_2', status: 'succeeded', payload: resource.attributes })).resolves.toBe(true);
    expect(terminal.rows[0]).toMatchObject({ externalRefundId: 'ref_2', status: 'FAILED' });

    // never re-point a row linked to a different PayMongo refund
    const linked = createService({ rows: [{ id: 55, externalRefundId: 'ref_other', status: BillingRefundStatus.PENDING }] });
    await expect(linked.service.applyProviderRefundUpdate({ id: 'ref_2', status: 'succeeded', payload: resource })).resolves.toBe(false);

    await expect(
      service.applyProviderRefundUpdate({ id: 'ref_3', status: 'succeeded', payload: { attributes: { metadata: { billing_refund_id: '999' } } } }),
    ).resolves.toBe(false);
  });
});
