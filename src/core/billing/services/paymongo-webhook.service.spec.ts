import * as crypto from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { WebhookProcessingStatus } from '#gr8neo/prisma/core';
import { PaymongoWebhookService } from './paymongo-webhook.service';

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
