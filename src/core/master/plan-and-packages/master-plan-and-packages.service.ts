import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BillingCycle, BillingIntervalUnit, Prisma, SubscriptionPlanStatus } from '#gr8neo/prisma/core';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { CreateMasterPlanAndPackageDto } from './dto/create-master-plan-and-package.dto';
import { UpdateMasterPlanAndPackageDto, UpdateMasterPlanAndPackageStatusDto } from './dto/update-master-plan-and-package.dto';
import { mapMasterPlanAndPackage, masterPlanAndPackageInclude } from './mappers/MasterPlanAndPackage.mapper';

@Injectable()
export class MasterPlanAndPackagesService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(private readonly prismaProvider: CorePrismaService) {}

  async listPlans() {
    const plans = await this.prisma.subscriptionPlan.findMany({
      include: masterPlanAndPackageInclude,
      orderBy: [{ scope: 'asc' }, { id: 'asc' }],
    });

    return {
      plans: plans.map(mapMasterPlanAndPackage),
    };
  }

  async createPlan(dto: CreateMasterPlanAndPackageDto) {
    const normalizedCode = await this.resolvePlanCode(dto.code, dto.name);
    const resolvedScope = this.resolveScope(dto);
    const normalizedSystemCodes = this.normalizeCodes(dto.systemCodes);
    const normalizedPrices = this.normalizePrices(dto.prices);
    const normalizedUsageRules = this.normalizeUsageRules(dto.usageRules);
    const normalizedDiscountTiers = this.normalizeDiscountTiers(dto.discountTiers);

    if (normalizedSystemCodes.length === 0) {
      throw new BadRequestException('Select at least one system.');
    }
    const selectedSystems = await this.prisma.moduleSystem.findMany({
      where: { code: { in: normalizedSystemCodes }, isActive: true },
      select: { id: true, code: true },
    });
    if (selectedSystems.length !== normalizedSystemCodes.length) {
      throw new BadRequestException('One or more system codes are invalid.');
    }
    const systemIdByCode = new Map(selectedSystems.map((system) => [system.code, system.id]));

    const monthlyPrice = normalizedPrices.find((price) => price.billingCycle === BillingCycle.MONTHLY);
    const yearlyPrice = normalizedPrices.find((price) => price.billingCycle === BillingCycle.YEARLY);

    if (!monthlyPrice || !yearlyPrice) {
      throw new BadRequestException('Monthly and yearly prices are required.');
    }

    const isActive = dto.status === SubscriptionPlanStatus.ACTIVE;
    const plan = await this.prisma.subscriptionPlan.create({
      data: {
        code: normalizedCode,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        currency: 'PHP',
        scope: resolvedScope,
        status: dto.status,
        trialDays: dto.trialDays,
        trialPriceInCents: dto.trialPriceInCents ?? 0,
        isActive,
        prices: {
          create: normalizedPrices.map((price) => ({
            billingCycle: price.billingCycle,
            intervalCount: price.intervalCount,
            intervalUnit: price.intervalUnit,
            priceInCents: price.priceInCents,
            compareAtInCents: price.compareAtInCents ?? null,
            isActive,
          })),
        },
        usageRules: {
          create: normalizedUsageRules.map((rule) => ({
            metric: rule.metric,
            freeCount: rule.freeCount,
            unitPriceInCents: rule.unitPriceInCents,
            isActive,
          })),
        },
        discountTiers: {
          create: normalizedDiscountTiers.map((tier) => ({
            metric: tier.metric,
            thresholdCount: tier.thresholdCount,
            discountPercent: new Prisma.Decimal(tier.discountPercent),
            isActive,
          })),
        },
        systems: {
          create: normalizedSystemCodes.map((systemCode) => ({
            systemId: systemIdByCode.get(systemCode)!,
            isEnabled: true,
          })),
        },
      },
      include: masterPlanAndPackageInclude,
    });

    return {
      message: 'Plan created.',
      plan: mapMasterPlanAndPackage(plan),
    };
  }

  async updatePlan(planId: number, dto: UpdateMasterPlanAndPackageDto) {
    const existing = await this.prisma.subscriptionPlan.findUnique({
      where: { id: planId },
      include: masterPlanAndPackageInclude,
    });
    if (!existing) {
      throw new NotFoundException('Plan not found.');
    }

    let normalizedCode = existing.code;
    if (dto.code && dto.code.trim()) {
      const candidateCode = this.normalizeCode(dto.code);
      if (candidateCode !== existing.code) {
        const conflict = await this.prisma.subscriptionPlan.findUnique({
          where: { code: candidateCode },
          select: { id: true },
        });
        if (conflict) {
          throw new BadRequestException('A plan with this code already exists.');
        }
        normalizedCode = candidateCode;
      }
    }

    const resolvedScope = dto.scopes || dto.scope ? this.resolveScope(dto as CreateMasterPlanAndPackageDto) : existing.scope;
    const isActive = dto.status ? dto.status === SubscriptionPlanStatus.ACTIVE : existing.isActive;

    const data: Prisma.SubscriptionPlanUpdateInput = {
      code: normalizedCode,
      ...(dto.name ? { name: dto.name.trim() } : {}),
      ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
      ...(dto.status ? { status: dto.status, isActive } : {}),
      ...(dto.trialDays !== undefined ? { trialDays: dto.trialDays } : {}),
      ...(dto.trialPriceInCents !== undefined ? { trialPriceInCents: dto.trialPriceInCents } : {}),
      scope: resolvedScope,
    };

    if (dto.systemCodes && dto.systemCodes.length > 0) {
      const normalizedSystemCodes = this.normalizeCodes(dto.systemCodes);
      const selectedSystems = await this.prisma.moduleSystem.findMany({
        where: { code: { in: normalizedSystemCodes }, isActive: true },
        select: { id: true, code: true },
      });
      if (selectedSystems.length !== normalizedSystemCodes.length) {
        throw new BadRequestException('One or more system codes are invalid.');
      }
      const systemIdByCode = new Map(selectedSystems.map((system) => [system.code, system.id]));

      data.systems = {
        deleteMany: {},
        create: normalizedSystemCodes.map((systemCode) => ({
          systemId: systemIdByCode.get(systemCode)!,
          isEnabled: true,
        })),
      };
    }

    if (dto.prices && dto.prices.length > 0) {
      const normalizedPrices = this.normalizePrices(dto.prices);
      const monthlyPrice = normalizedPrices.find((price) => price.billingCycle === BillingCycle.MONTHLY);
      const yearlyPrice = normalizedPrices.find((price) => price.billingCycle === BillingCycle.YEARLY);

      if (!monthlyPrice || !yearlyPrice) {
        throw new BadRequestException('Monthly and yearly prices are required.');
      }

      data.prices = {
        deleteMany: {},
        create: normalizedPrices.map((price) => ({
          billingCycle: price.billingCycle,
          intervalCount: price.intervalCount,
          intervalUnit: price.intervalUnit,
          priceInCents: price.priceInCents,
          compareAtInCents: price.compareAtInCents ?? null,
          isActive,
        })),
      };
    }

    if (dto.usageRules) {
      const normalizedUsageRules = this.normalizeUsageRules(dto.usageRules);
      data.usageRules = {
        deleteMany: {},
        create: normalizedUsageRules.map((rule) => ({
          metric: rule.metric,
          freeCount: rule.freeCount,
          unitPriceInCents: rule.unitPriceInCents,
          isActive,
        })),
      };
    }

    if (dto.discountTiers) {
      const normalizedDiscountTiers = this.normalizeDiscountTiers(dto.discountTiers);
      data.discountTiers = {
        deleteMany: {},
        create: normalizedDiscountTiers.map((tier) => ({
          metric: tier.metric,
          thresholdCount: tier.thresholdCount,
          discountPercent: new Prisma.Decimal(tier.discountPercent),
          isActive,
        })),
      };
    }

    const updated = await this.prisma.subscriptionPlan.update({
      where: { id: planId },
      data,
      include: masterPlanAndPackageInclude,
    });

    return {
      message: 'Plan updated.',
      plan: mapMasterPlanAndPackage(updated),
    };
  }

  async updateStatus(planId: number, dto: UpdateMasterPlanAndPackageStatusDto) {
    const existing = await this.prisma.subscriptionPlan.findUnique({
      where: { id: planId },
      select: { id: true, status: true, isActive: true },
    });
    if (!existing) {
      throw new NotFoundException('Plan not found.');
    }

    let isActive = existing.isActive;
    let status = existing.status;

    if (dto.status) {
      status = dto.status;
      isActive = dto.status === SubscriptionPlanStatus.ACTIVE;
    } else if (dto.isActive !== undefined) {
      isActive = dto.isActive;
      status = dto.isActive ? SubscriptionPlanStatus.ACTIVE : SubscriptionPlanStatus.INACTIVE;
    }

    const updated = await this.prisma.subscriptionPlan.update({
      where: { id: planId },
      data: {
        isActive,
        status,
      },
      include: masterPlanAndPackageInclude,
    });

    return {
      message: `Plan ${isActive ? 'activated' : 'deactivated'}.`,
      plan: mapMasterPlanAndPackage(updated),
    };
  }

  private async resolvePlanCode(providedCode: string | null | undefined, name: string): Promise<string> {
    if (providedCode?.trim()) {
      const normalized = this.normalizeCode(providedCode);
      const existingPlan = await this.prisma.subscriptionPlan.findUnique({
        where: { code: normalized },
        select: { id: true },
      });
      if (existingPlan) {
        throw new BadRequestException('A plan with this code already exists.');
      }
      return normalized;
    }

    const baseCode = this.slugifyToCode(name);
    let candidateCode = baseCode;
    let counter = 1;
    while (true) {
      const existing = await this.prisma.subscriptionPlan.findUnique({
        where: { code: candidateCode },
        select: { id: true },
      });
      if (!existing) {
        return candidateCode;
      }
      counter += 1;
      candidateCode = `${baseCode}_${counter}`;
    }
  }

  private resolveScope(dto: CreateMasterPlanAndPackageDto) {
    if (dto.scopes && dto.scopes.length > 0) {
      if (dto.scopes.includes('ALL') || (dto.scopes.includes('ONBOARDING') && dto.scopes.includes('ADDITIONAL_COMPANY'))) {
        return 'ALL';
      }
      if (dto.scopes.includes('ONBOARDING')) {
        return 'ONBOARDING';
      }
      if (dto.scopes.includes('ADDITIONAL_COMPANY')) {
        return 'ADDITIONAL_COMPANY';
      }
    }
    return dto.scope ?? 'ALL';
  }

  private slugifyToCode(value: string) {
    const slug = value
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return slug || 'PLAN';
  }

  private normalizeCode(code: string) {
    return code.trim().toUpperCase().replace(/\s+/g, '_');
  }

  private normalizeCodes(codes: string[]) {
    return [...new Set(codes.map((code) => code.trim().toUpperCase()).filter((code) => code.length > 0))];
  }

  private normalizePrices(prices: CreateMasterPlanAndPackageDto['prices']) {
    const uniquePrices = new Map<BillingCycle, (typeof prices)[number]>();

    for (const price of prices) {
      uniquePrices.set(price.billingCycle, {
        ...price,
        intervalCount: price.intervalCount || 1,
        intervalUnit: price.intervalUnit || (price.billingCycle === BillingCycle.YEARLY ? BillingIntervalUnit.YEAR : BillingIntervalUnit.MONTH),
      });
    }

    return [...uniquePrices.values()];
  }

  private normalizeUsageRules(usageRules?: CreateMasterPlanAndPackageDto['usageRules']) {
    if (!usageRules || usageRules.length === 0) return [];
    return [...new Map(usageRules.map((rule) => [rule.metric, rule])).values()];
  }

  private normalizeDiscountTiers(discountTiers?: CreateMasterPlanAndPackageDto['discountTiers']) {
    if (!discountTiers || discountTiers.length === 0) return [];
    return [...discountTiers].sort((left, right) => left.metric.localeCompare(right.metric) || left.thresholdCount - right.thresholdCount);
  }
}
