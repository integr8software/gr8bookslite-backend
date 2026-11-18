import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BillingCycle, SubscriptionPlanStatus } from '#gr8neo/prisma/core';
import { MasterAddOnsService } from './master-add-ons.service';

describe('MasterAddOnsService', () => {
  let service: MasterAddOnsService;
  let prisma: {
    addOn: { findUnique: jest.Mock; findMany: jest.Mock; create: jest.Mock; update: jest.Mock };
    module: { findMany: jest.Mock };
    companySubscription: { findFirst: jest.Mock };
    companySubscriptionAddOn: { findFirst: jest.Mock; create: jest.Mock; updateMany: jest.Mock };
  };

  const createdRecord = (data: { code: string; name: string }) => ({
    id: 1,
    ...data,
    description: null,
    currency: 'PHP',
    status: 'ACTIVE',
    isActive: true,
    usageMetric: null,
    prices: [
      { billingCycle: 'MONTHLY', priceInCents: 150000 },
      { billingCycle: 'YEARLY', priceInCents: 1500000 },
    ],
    modules: [{ module: { id: 7, code: 'FIN_REPORTS', name: 'Financial Reports', system: 'BOOKS' } }],
    _count: { companySubscriptions: 0 },
    createdAt: new Date('2026-11-18T00:00:00Z'),
    updatedAt: new Date('2026-11-18T00:00:00Z'),
  });

  beforeEach(() => {
    prisma = {
      addOn: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
      module: { findMany: jest.fn().mockResolvedValue([{ id: 7 }]) },
      companySubscription: { findFirst: jest.fn() },
      companySubscriptionAddOn: { findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    };
    service = new MasterAddOnsService({ persistence: prisma as never } as never);
  });

  it('creates an add-on with generated code, monthly + yearly prices and module links', async () => {
    prisma.addOn.findUnique.mockResolvedValue(null);
    prisma.addOn.create.mockImplementation(({ data }) => createdRecord(data));

    const result = await service.createAddOn({
      name: 'Advanced Reporting',
      status: SubscriptionPlanStatus.ACTIVE,
      monthlyPriceInCents: 150000,
      yearlyPriceInCents: 1500000,
      moduleCodes: ['FIN_REPORTS'],
    });

    const data = prisma.addOn.create.mock.calls[0][0].data;
    expect(data.code).toBe('ADVANCED_REPORTING');
    expect(data.prices.create).toHaveLength(2);
    expect(data.modules.create).toEqual([{ moduleId: 7 }]);
    expect(result.addOn.monthlyPriceInCents).toBe(150000);
  });

  it('rejects unknown or inactive module codes', async () => {
    prisma.addOn.findUnique.mockResolvedValue(null);
    prisma.module.findMany.mockResolvedValue([]);

    await expect(
      service.createAddOn({ name: 'Bad', status: SubscriptionPlanStatus.ACTIVE, monthlyPriceInCents: 0, yearlyPriceInCents: 0, moduleCodes: ['NOPE'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('grants an add-on once, snapshotting the price for the subscription billing cycle', async () => {
    prisma.addOn.findUnique.mockResolvedValue({
      id: 1,
      isActive: true,
      prices: [
        { billingCycle: BillingCycle.MONTHLY, priceInCents: 100000 },
        { billingCycle: BillingCycle.YEARLY, priceInCents: 1000000 },
      ],
    });
    prisma.companySubscription.findFirst.mockResolvedValue({ id: 5, billingCycle: BillingCycle.YEARLY });
    prisma.companySubscriptionAddOn.findFirst.mockResolvedValue(null);

    await service.grantToCompany(1, 9);

    expect(prisma.companySubscriptionAddOn.create).toHaveBeenCalledWith({
      data: { companySubscriptionId: 5, addOnId: 1, billingCycle: BillingCycle.YEARLY, priceInCents: 1000000 },
    });

    prisma.companySubscriptionAddOn.findFirst.mockResolvedValue({ id: 1 });
    await service.grantToCompany(1, 9);
    expect(prisma.companySubscriptionAddOn.create).toHaveBeenCalledTimes(1);
  });

  it('updates a usage add-on price but ignores code and module changes', async () => {
    prisma.addOn.findUnique.mockResolvedValue({ ...createdRecord({ code: 'USAGE_USER', name: 'Additional User' }), usageMetric: 'USER', modules: [] });
    prisma.addOn.update.mockImplementation(({ data }) => ({
      ...createdRecord({ code: data.code, name: 'Additional User' }),
      usageMetric: 'USER',
      modules: [],
    }));

    await service.updateAddOn(1, { code: 'OTHER', monthlyPriceInCents: 9900, yearlyPriceInCents: 99000, moduleCodes: ['FIN_REPORTS'] });

    const data = prisma.addOn.update.mock.calls[0][0].data;
    expect(data.code).toBe('USAGE_USER');
    expect(data.modules).toBeUndefined();
    expect(data.prices.create.map((price: { priceInCents: number }) => price.priceInCents)).toEqual([9900, 99000]);
    expect(prisma.module.findMany).not.toHaveBeenCalled();
  });

  it('refuses to grant a usage add-on to a company', async () => {
    prisma.addOn.findUnique.mockResolvedValue({ id: 2, isActive: true, usageMetric: 'BRANCH', prices: [] });

    await expect(service.grantToCompany(2, 9)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('fails to revoke when the add-on is not active for the company', async () => {
    prisma.companySubscription.findFirst.mockResolvedValue({ id: 5, billingCycle: BillingCycle.MONTHLY });
    prisma.companySubscriptionAddOn.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.revokeFromCompany(1, 9)).rejects.toBeInstanceOf(NotFoundException);
  });
});
