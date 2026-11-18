import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BillingCycle, BillingIntervalUnit, CompanySubscriptionAddOnStatus, SubscriptionPlanStatus } from '#gr8neo/prisma/core';
import { UsableCompanySubscriptionStatuses } from '../../../common/access/entitlements/entitlement.service';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { resolveAddOnPriceForCycle } from '../../workspace/billing-subscriptions/utils/billing-quote.util';
import { CreateMasterAddOnDto, UpdateMasterAddOnStatusDto } from './dto/create-master-add-on.dto';
import { UpdateMasterAddOnDto } from './dto/update-master-add-on.dto';
import { mapMasterAddOn, masterAddOnInclude } from './mappers/MasterAddOn.mapper';

@Injectable()
export class MasterAddOnsService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(private readonly prismaProvider: CorePrismaService) {}

  async listAddOns() {
    const addOns = (await this.prisma.addOn.findMany({ include: masterAddOnInclude, orderBy: [{ id: 'asc' }] })).map(mapMasterAddOn);

    // Usage add-ons (Branch/Satellite/User) are seeded by migration and set the prorated per-unit price.
    return { usageAddOns: addOns.filter((addOn) => addOn.usageMetric), addOns: addOns.filter((addOn) => !addOn.usageMetric) };
  }

  async createAddOn(dto: CreateMasterAddOnDto) {
    const code = await this.resolveCode(dto.code, dto.name);
    const moduleIds = await this.resolveModuleIds(dto.moduleCodes);
    const isActive = dto.status === SubscriptionPlanStatus.ACTIVE;

    const addOn = await this.prisma.addOn.create({
      data: {
        code,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        status: dto.status,
        isActive,
        prices: { create: this.buildPrices(dto.monthlyPriceInCents, dto.yearlyPriceInCents, isActive) },
        modules: { create: moduleIds.map((moduleId) => ({ moduleId })) },
      },
      include: masterAddOnInclude,
    });

    return { message: 'Add-on created.', addOn: mapMasterAddOn(addOn) };
  }

  async updateAddOn(addOnId: number, dto: UpdateMasterAddOnDto) {
    const existing = await this.prisma.addOn.findUnique({ where: { id: addOnId }, include: masterAddOnInclude });
    if (!existing) throw new NotFoundException('Add-on not found.');

    const isActive = dto.status ? dto.status === SubscriptionPlanStatus.ACTIVE : existing.isActive;
    const isUsageAddOn = existing.usageMetric !== null;
    let code = existing.code;
    // Built-in usage add-ons keep their code and have no modules.
    if (!isUsageAddOn && dto.code?.trim()) {
      const candidate = this.normalizeCode(dto.code);
      if (candidate !== existing.code) {
        await this.assertCodeAvailable(candidate);
        code = candidate;
      }
    }

    const monthly = dto.monthlyPriceInCents ?? existing.prices.find((price) => price.billingCycle === BillingCycle.MONTHLY)?.priceInCents ?? 0;
    const yearly = dto.yearlyPriceInCents ?? existing.prices.find((price) => price.billingCycle === BillingCycle.YEARLY)?.priceInCents ?? 0;
    const moduleIds = !isUsageAddOn && dto.moduleCodes ? await this.resolveModuleIds(dto.moduleCodes) : null;

    const updated = await this.prisma.addOn.update({
      where: { id: addOnId },
      data: {
        code,
        ...(dto.name ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
        ...(dto.status ? { status: dto.status, isActive } : {}),
        prices: { deleteMany: {}, create: this.buildPrices(monthly, yearly, isActive) },
        ...(moduleIds ? { modules: { deleteMany: {}, create: moduleIds.map((moduleId) => ({ moduleId })) } } : {}),
      },
      include: masterAddOnInclude,
    });

    return { message: 'Add-on updated.', addOn: mapMasterAddOn(updated) };
  }

  async updateStatus(addOnId: number, dto: UpdateMasterAddOnStatusDto) {
    const existing = await this.prisma.addOn.findUnique({ where: { id: addOnId }, select: { id: true, status: true, isActive: true } });
    if (!existing) throw new NotFoundException('Add-on not found.');

    let { isActive, status } = existing;
    if (dto.status) {
      status = dto.status;
      isActive = dto.status === SubscriptionPlanStatus.ACTIVE;
    } else if (dto.isActive !== undefined) {
      isActive = dto.isActive;
      status = dto.isActive ? SubscriptionPlanStatus.ACTIVE : SubscriptionPlanStatus.INACTIVE;
    }

    const updated = await this.prisma.addOn.update({
      where: { id: addOnId },
      data: { isActive, status, prices: { updateMany: { where: {}, data: { isActive } } } },
      include: masterAddOnInclude,
    });

    return { message: `Add-on ${isActive ? 'activated' : 'deactivated'}.`, addOn: mapMasterAddOn(updated) };
  }

  /** Grants the add-on to the company's current subscription; idempotent while an ACTIVE grant exists. */
  async grantToCompany(addOnId: number, companyId: number) {
    const addOn = await this.prisma.addOn.findUnique({ where: { id: addOnId }, include: { prices: true } });
    if (!addOn || !addOn.isActive) throw new NotFoundException('Active add-on not found.');
    if (addOn.usageMetric) throw new BadRequestException('Branch, satellite and user add-ons are charged by usage and cannot be granted.');

    const subscription = await this.findUsableSubscription(companyId);
    const existing = await this.prisma.companySubscriptionAddOn.findFirst({
      where: { companySubscriptionId: subscription.id, addOnId, status: CompanySubscriptionAddOnStatus.ACTIVE },
    });
    if (existing) return { message: 'Add-on already granted.', companyId, addOnId };

    await this.prisma.companySubscriptionAddOn.create({
      data: {
        companySubscriptionId: subscription.id,
        addOnId,
        billingCycle: subscription.billingCycle,
        priceInCents: resolveAddOnPriceForCycle(addOn.prices, subscription.billingCycle),
      },
    });

    return { message: 'Add-on granted.', companyId, addOnId };
  }

  async revokeFromCompany(addOnId: number, companyId: number) {
    const subscription = await this.findUsableSubscription(companyId);
    const result = await this.prisma.companySubscriptionAddOn.updateMany({
      where: { companySubscriptionId: subscription.id, addOnId, status: CompanySubscriptionAddOnStatus.ACTIVE },
      data: { status: CompanySubscriptionAddOnStatus.CANCELED, canceledAt: new Date() },
    });
    if (result.count === 0) throw new NotFoundException('Add-on is not active for this company.');

    return { message: 'Add-on revoked.', companyId, addOnId };
  }

  private async findUsableSubscription(companyId: number) {
    const subscription = await this.prisma.companySubscription.findFirst({
      where: { companyId, status: { in: UsableCompanySubscriptionStatuses } },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, billingCycle: true },
    });
    if (!subscription) throw new NotFoundException('Company has no active subscription.');

    return subscription;
  }

  private async resolveModuleIds(moduleCodes: string[]) {
    const codes = [...new Set(moduleCodes.map((code) => code.trim()).filter(Boolean))];
    if (codes.length === 0) throw new BadRequestException('Select at least one module.');

    const modules = await this.prisma.module.findMany({ where: { code: { in: codes }, isActive: true }, select: { id: true } });
    if (modules.length !== codes.length) throw new BadRequestException('One or more module codes are invalid or inactive.');

    return modules.map((module) => module.id);
  }

  private buildPrices(monthlyPriceInCents: number, yearlyPriceInCents: number, isActive: boolean) {
    return [
      { billingCycle: BillingCycle.MONTHLY, intervalCount: 1, intervalUnit: BillingIntervalUnit.MONTH, priceInCents: monthlyPriceInCents, isActive },
      { billingCycle: BillingCycle.YEARLY, intervalCount: 1, intervalUnit: BillingIntervalUnit.YEAR, priceInCents: yearlyPriceInCents, isActive },
    ];
  }

  private async resolveCode(providedCode: string | null | undefined, name: string) {
    if (providedCode?.trim()) {
      const code = this.normalizeCode(providedCode);
      await this.assertCodeAvailable(code);
      return code;
    }

    const base = this.normalizeCode(name.replace(/[^A-Za-z0-9\s]+/g, ' ')) || 'ADD_ON';
    let candidate = base;
    for (let counter = 2; await this.prisma.addOn.findUnique({ where: { code: candidate }, select: { id: true } }); counter += 1) {
      candidate = `${base}_${counter}`;
    }
    return candidate;
  }

  private async assertCodeAvailable(code: string) {
    const conflict = await this.prisma.addOn.findUnique({ where: { code }, select: { id: true } });
    if (conflict) throw new BadRequestException('An add-on with this code already exists.');
  }

  private normalizeCode(code: string) {
    return code.trim().toUpperCase().replace(/\s+/g, '_');
  }
}
