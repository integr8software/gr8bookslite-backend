import { toPaymentIntentMetadata } from './paymongo.service';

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
