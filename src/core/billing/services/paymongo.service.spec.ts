import { ConfigService } from '@nestjs/config';
import { PaymongoService, toPaymentIntentMetadata } from './paymongo.service';

describe('toPaymentIntentMetadata', () => {
  it('sends string values only, since PayMongo payment intents reject numbers', () => {
    expect(toPaymentIntentMetadata({ company_id: 20, addon_purpose: 'ADDITIONAL_USER', live: false, company_subscription_id: null })).toEqual({
      company_id: '20',
      addon_purpose: 'ADDITIONAL_USER',
      live: 'false',
    });
    expect(toPaymentIntentMetadata(undefined)).toBeUndefined();
  });
});

describe('PaymongoService.createRefund', () => {
  afterEach(() => jest.restoreAllMocks());

  it('createRefund posts amount, payment_id and reason to /refunds', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ data: { id: 'ref_1' } }) } as Response);
    const service = new PaymongoService({ get: (key: string) => (key === 'PAYMONGO_SECRET_KEY' ? 'sk_test' : undefined) } as unknown as ConfigService);

    await service.createRefund({ paymentId: 'pay_123', amountInCents: 5000, reason: 'requested_by_customer', notes: 'dup seat' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toEqual(expect.stringMatching(/\/refunds$/));
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({
      data: { attributes: { amount: 5000, payment_id: 'pay_123', reason: 'requested_by_customer', notes: 'dup seat' } },
    });

    await service.createRefund({ paymentId: 'pay_123', amountInCents: 5000, reason: 'others', metadata: { billing_refund_id: 7 } });
    expect(JSON.parse(fetchMock.mock.calls[1][1]?.body as string).data.attributes.metadata).toEqual({ billing_refund_id: '7' });
  });
});
