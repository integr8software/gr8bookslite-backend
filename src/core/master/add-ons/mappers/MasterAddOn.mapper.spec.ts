import { BillingCycle, SubscriptionPlanStatus, SubscriptionUsageMetric } from '#gr8neo/prisma/core';
import { mapMasterAddOn, type MasterAddOnRecord } from './MasterAddOn.mapper';

describe('mapMasterAddOn', () => {
  const record = (overrides: Partial<MasterAddOnRecord> = {}) =>
    ({
      id: 3,
      code: 'USAGE_USER',
      name: 'Additional User',
      description: null,
      currency: 'PHP',
      status: SubscriptionPlanStatus.ACTIVE,
      isActive: true,
      usageMetric: SubscriptionUsageMetric.USER,
      prices: [
        { billingCycle: BillingCycle.YEARLY, priceInCents: 100000 },
        { billingCycle: BillingCycle.MONTHLY, priceInCents: 10000 },
      ],
      modules: [],
      _count: { companySubscriptions: 0 },
      createdAt: new Date('2026-11-18T00:00:00.000Z'),
      updatedAt: new Date('2026-11-18T01:00:00.000Z'),
      ...overrides,
    }) as unknown as MasterAddOnRecord;

  it('picks the monthly and yearly price by billing cycle, not by row order', () => {
    expect(mapMasterAddOn(record())).toMatchObject({
      usageMetric: SubscriptionUsageMetric.USER,
      monthlyPriceInCents: 10000,
      yearlyPriceInCents: 100000,
      description: '',
      createdAt: '2026-11-18T00:00:00.000Z',
    });
  });

  it('prices a missing cycle at 0 and maps module add-on links and active grant count', () => {
    const mapped = mapMasterAddOn(
      record({
        usageMetric: null,
        prices: [{ billingCycle: BillingCycle.MONTHLY, priceInCents: 150000 }],
        modules: [{ module: { id: 7, code: 'FIN_REPORTS', name: 'Financial Reports', system: 'BOOKS' } }],
        _count: { companySubscriptions: 2 },
      } as unknown as Partial<MasterAddOnRecord>),
    );

    expect(mapped).toMatchObject({ usageMetric: null, monthlyPriceInCents: 150000, yearlyPriceInCents: 0, subscribedCompanyCount: 2 });
    expect(mapped.modules).toEqual([{ id: 7, code: 'FIN_REPORTS', name: 'Financial Reports', system: 'BOOKS' }]);
  });
});
