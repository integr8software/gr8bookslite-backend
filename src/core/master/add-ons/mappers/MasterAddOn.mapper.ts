import { BillingCycle, CompanySubscriptionAddOnStatus, Prisma } from '#gr8neo/prisma/core';
import type { MasterAddOnResponseDto } from '../dto/master-add-on-response.dto';

export const masterAddOnInclude = Prisma.validator<Prisma.AddOnInclude>()({
  prices: { orderBy: [{ billingCycle: 'asc' }] },
  modules: { include: { module: true }, orderBy: [{ module: { code: 'asc' } }] },
  _count: { select: { companySubscriptions: { where: { status: CompanySubscriptionAddOnStatus.ACTIVE } } } },
});

export type MasterAddOnRecord = Prisma.AddOnGetPayload<{ include: typeof masterAddOnInclude }>;

export function mapMasterAddOn(addOn: MasterAddOnRecord): MasterAddOnResponseDto {
  const priceFor = (cycle: BillingCycle) => addOn.prices.find((price) => price.billingCycle === cycle)?.priceInCents ?? 0;

  return {
    id: addOn.id,
    code: addOn.code,
    name: addOn.name,
    description: addOn.description ?? '',
    currency: addOn.currency,
    status: addOn.status,
    isActive: addOn.isActive,
    usageMetric: addOn.usageMetric,
    monthlyPriceInCents: priceFor(BillingCycle.MONTHLY),
    yearlyPriceInCents: priceFor(BillingCycle.YEARLY),
    modules: addOn.modules.map((link) => ({
      id: link.module.id,
      code: link.module.code,
      name: link.module.name,
      system: link.module.system,
    })),
    subscribedCompanyCount: addOn._count.companySubscriptions,
    createdAt: addOn.createdAt.toISOString(),
    updatedAt: addOn.updatedAt.toISOString(),
  };
}
