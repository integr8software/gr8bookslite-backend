import * as crypto from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { WebhookProcessingStatus } from '#gr8neo/prisma/core';
import { applyScheduledAddOnCancellations } from '../utils/ScheduledAddOnCancellation.util';
import { PaymongoWebhookService } from './paymongo-webhook.service';

jest.mock('../utils/ScheduledAddOnCancellation.util', () => ({ applyScheduledAddOnCancellations: jest.fn().mockResolvedValue(undefined) }));

describe('PaymongoWebhookService refund events', () => {
  const secret = 'whsec_test';

  function build(applyProviderRefundUpdate = jest.fn().mockResolvedValue(true)) {
    const billingWebhookEvent = {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: BigInt(1) }),
      update: jest.fn().mockResolvedValue({}),
    };
    const service = new PaymongoWebhookService(
      { persistence: { billingWebhookEvent } } as never,
      { getWebhookSecret: () => secret, getWebhookToleranceInSeconds: () => 300 } as never,
      {} as never,
      { applyProviderRefundUpdate } as never,
    );
    return { service, billingWebhookEvent, applyProviderRefundUpdate };
  }

  function signed(eventType: string, data: Record<string, unknown>) {
    const rawBody = JSON.stringify({ data: { id: 'evt_1', type: 'event', attributes: { type: eventType, livemode: false, data } } });
    const t = String(Math.floor(Date.now() / 1000));
    const te = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
    return { rawBody, header: `t=${t},te=${te},li=` };
  }

  const finalStatus = (m: ReturnType<typeof build>) => m.billingWebhookEvent.update.mock.calls.at(-1)?.[0].data.processingStatus;

  it('payment.refund.updated updates the local refund status', async () => {
    const m = build();
    const refund = { id: 'ref_1', type: 'refund', attributes: { status: 'succeeded' } };
    const { rawBody, header } = signed('payment.refund.updated', refund);

    await m.service.handleWebhook(rawBody, header);

    expect(m.applyProviderRefundUpdate).toHaveBeenCalledWith({ id: 'ref_1', status: 'succeeded', payload: refund });
    expect(finalStatus(m)).toBe(WebhookProcessingStatus.PROCESSED);
  });

  it('payment.refunded applies each refund on the payment', async () => {
    const m = build();
    const refunds = [
      { id: 'ref_1', attributes: { status: 'pending' } },
      { id: 'ref_2', attributes: { status: 'succeeded' } },
    ];
    const { rawBody, header } = signed('payment.refunded', { id: 'pay_1', type: 'payment', attributes: { refunds } });

    await m.service.handleWebhook(rawBody, header);

    expect(m.applyProviderRefundUpdate).toHaveBeenCalledTimes(2);
    expect(m.applyProviderRefundUpdate).toHaveBeenCalledWith({ id: 'ref_2', status: 'succeeded', payload: refunds[1] });
  });

  it('marks the event IGNORED when no local refund matches', async () => {
    const m = build(jest.fn().mockResolvedValue(false));
    const { rawBody, header } = signed('payment.refund.updated', { id: 'ref_9', attributes: { status: 'failed' } });

    await m.service.handleWebhook(rawBody, header);

    expect(finalStatus(m)).toBe(WebhookProcessingStatus.IGNORED);
  });

  it('does not touch refunds when the signature is invalid', async () => {
    const m = build();
    const { rawBody } = signed('payment.refund.updated', { id: 'ref_1', attributes: { status: 'succeeded' } });

    await expect(m.service.handleWebhook(rawBody, `t=${Math.floor(Date.now() / 1000)},te=bad,li=`)).rejects.toBeInstanceOf(BadRequestException);
    expect(m.applyProviderRefundUpdate).not.toHaveBeenCalled();
  });
});

describe('PaymongoWebhookService AUTO renewal invoices', () => {
  const secret = 'whsec_test';

  function build(subscription: Record<string, unknown> = {}) {
    const billingWebhookEvent = {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: BigInt(1) }),
      update: jest.fn().mockResolvedValue({}),
    };
    // A tiny invoice store so status reads see what earlier events committed.
    const invoices = new Map<string, { status: string }>();
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      subscriptionInvoice: {
        findUnique: jest.fn(({ where }: { where: { externalInvoiceId: string } }) => Promise.resolve(invoices.get(where.externalInvoiceId) ?? null)),
        upsert: jest.fn(({ where, update, create }: { where: { externalInvoiceId: string }; update: { status?: string }; create: { status: string } }) => {
          const existing = invoices.get(where.externalInvoiceId);
          invoices.set(where.externalInvoiceId, existing ? { status: update.status ?? existing.status } : { status: create.status });
          return Promise.resolve({});
        }),
      },
      companySubscription: { update: jest.fn().mockResolvedValue({}) },
    };
    const persistence = {
      billingWebhookEvent,
      companySubscription: {
        findUnique: jest.fn().mockResolvedValue({
          id: 9,
          companyId: 20,
          currentPeriodStartAt: new Date('2026-11-01T00:00:00.000Z'),
          latestPaymentIntentId: null,
          ...subscription,
        }),
      },
      $transaction: jest.fn(async (fn: (client: unknown) => unknown) => fn(tx)),
    };
    const billingService = { chargeRenewalAddOns: jest.fn().mockResolvedValue({ status: 'SKIPPED' }) };
    const service = new PaymongoWebhookService(
      { persistence } as never,
      { getWebhookSecret: () => secret, getWebhookToleranceInSeconds: () => 300 } as never,
      {} as never,
      {} as never,
      billingService as never,
    );
    return { service, tx, billingService, invoices };
  }

  function signedInvoice(eventType: string, status: string, periodStartAt: Date, eventId = `evt_${eventType}`) {
    const data = {
      id: 'inv_1',
      type: 'invoice',
      attributes: { subscription_id: 'subs_1', status, period_start_at: Math.floor(periodStartAt.getTime() / 1000) },
    };
    const rawBody = JSON.stringify({ data: { id: eventId, type: 'event', attributes: { type: eventType, livemode: false, data } } });
    const t = String(Math.floor(Date.now() / 1000));
    const te = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
    return { rawBody, header: `t=${t},te=${te},li=` };
  }

  beforeEach(() => jest.mocked(applyScheduledAddOnCancellations).mockClear());

  it('removes scheduled add-ons in the PAID transaction, then bills the extras without them', async () => {
    const m = build();
    const { rawBody, header } = signedInvoice('subscription.invoice.paid', 'paid', new Date('2026-12-01T00:00:00.000Z'));

    await m.service.handleWebhook(rawBody, header);

    expect(applyScheduledAddOnCancellations).toHaveBeenCalledWith(m.tx, 20, null);
    expect(m.billingService.chargeRenewalAddOns).toHaveBeenCalled();
  });

  it('does not remove scheduled add-ons for an unpaid invoice or an invoice of an earlier period', async () => {
    const unpaid = build();
    const created = signedInvoice('subscription.invoice.created', 'open', new Date('2026-12-01T00:00:00.000Z'));
    await unpaid.service.handleWebhook(created.rawBody, created.header);

    const stale = build();
    const late = signedInvoice('subscription.invoice.paid', 'paid', new Date('2026-10-01T00:00:00.000Z'));
    await stale.service.handleWebhook(late.rawBody, late.header);

    expect(applyScheduledAddOnCancellations).not.toHaveBeenCalled();
  });

  it('a second paid event for the same invoice does not apply scheduled removals again', async () => {
    const m = build();
    const first = signedInvoice('subscription.invoice.paid', 'paid', new Date('2026-12-01T00:00:00.000Z'));
    await m.service.handleWebhook(first.rawBody, first.header);
    expect(applyScheduledAddOnCancellations).toHaveBeenCalledTimes(1);

    // An item scheduled after the renewal must stay: the invoice is already PAID when the next event arrives.
    const second = signedInvoice('subscription.invoice.paid', 'paid', new Date('2026-12-01T00:00:00.000Z'), 'evt_redelivered');
    await m.service.handleWebhook(second.rawBody, second.header);

    expect(m.tx.subscriptionInvoice.findUnique).toHaveBeenCalledWith({ where: { externalInvoiceId: 'inv_1' }, select: { status: true } });
    expect(applyScheduledAddOnCancellations).toHaveBeenCalledTimes(1);
  });

  it('removals commit with the PAID transition even if chargeRenewalAddOns then fails', async () => {
    const m = build();
    m.billingService.chargeRenewalAddOns.mockRejectedValueOnce(new Error('PayMongo down'));
    const paid = signedInvoice('subscription.invoice.paid', 'paid', new Date('2026-12-01T00:00:00.000Z'));

    await expect(m.service.handleWebhook(paid.rawBody, paid.header)).rejects.toThrow();

    // The removals ran in the same transaction that recorded PAID, and before the failing charge.
    const removalTx = jest.mocked(applyScheduledAddOnCancellations).mock.calls[0]?.[0];
    expect(removalTx).toBe(m.tx);
    expect(jest.mocked(applyScheduledAddOnCancellations).mock.invocationCallOrder[0]).toBeLessThan(
      m.billingService.chargeRenewalAddOns.mock.invocationCallOrder[0],
    );
    expect(m.tx.subscriptionInvoice.upsert).toHaveBeenCalledTimes(1);
    expect(m.tx.$executeRaw).toHaveBeenCalled();

    // Redelivery: the invoice is already PAID, so nothing re-applies, and the charge is retried.
    await m.service.handleWebhook(paid.rawBody, paid.header);
    expect(applyScheduledAddOnCancellations).toHaveBeenCalledTimes(1);
    expect(m.billingService.chargeRenewalAddOns).toHaveBeenCalledTimes(2);
  });

  it('a late non-paid invoice event does not downgrade a PAID invoice', async () => {
    const m = build();
    const paid = signedInvoice('subscription.invoice.paid', 'paid', new Date('2026-12-01T00:00:00.000Z'));
    await m.service.handleWebhook(paid.rawBody, paid.header);

    const late = signedInvoice('subscription.invoice.finalized', 'open', new Date('2026-12-01T00:00:00.000Z'), 'evt_late');
    await m.service.handleWebhook(late.rawBody, late.header);
    expect(m.invoices.get('inv_1')?.status).toBe('PAID');

    // So a later PAID redelivery is still not a new transition.
    const again = signedInvoice('subscription.invoice.paid', 'paid', new Date('2026-12-01T00:00:00.000Z'), 'evt_again');
    await m.service.handleWebhook(again.rawBody, again.header);
    expect(applyScheduledAddOnCancellations).toHaveBeenCalledTimes(1);
  });
});
