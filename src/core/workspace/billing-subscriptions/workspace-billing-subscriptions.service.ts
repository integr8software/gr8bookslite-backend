import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  BillingCycle,
  BillingIntervalUnit,
  BillingMode,
  BillingProvider,
  CompanyStatus,
  MembershipRole,
  MembershipStatus,
  SubscriptionStatus,
} from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import type { CreateBillingRefundDto } from '../../billing/dto/create-billing-refund.dto';
import { BillingRefundService } from '../../billing/services/billing-refund.service';
import { WorkspaceAuditLogsService } from '../audit-logs/workspace-audit-logs.service';
import { WorkspaceCompaniesService } from '../companies/workspace-companies.service';
import type { UpdateWorkspaceBillingPaymentMethodDto } from './dto/update-workspace-billing-payment-method.dto';
import type {
  WorkspaceBillingCompanySubscriptionItemResponseDto,
  WorkspaceBillingPaymentMethodItemResponseDto,
  WorkspaceBillingSubscriptionsResponseDto,
} from './dto/workspace-billing-subscription-response.dto';
import {
  buildWorkspaceBillingSubscriptionSummary,
  mapWorkspaceBillingCompanySubscription,
  mapWorkspaceBillingPaymentMethod,
} from './mappers/workspace-billing-subscription.mapper';
import { UsageAddOnPriceQuery } from './utils/billing-quote.util';
import { WorkspaceBillingSubscriptionCompanyInclude } from './prisma/workspace-billing-subscription.include';

@Injectable()
export class WorkspaceBillingSubscriptionsService {
  private get prisma() {
    return this.prismaProvider?.persistence ?? (this.prismaProvider as unknown as CorePrismaService['persistence']);
  }

  constructor(
    private readonly prismaProvider: CorePrismaService,
    private readonly billingRefundService: BillingRefundService,
    private readonly workspaceCompaniesService: WorkspaceCompaniesService,
    private readonly auditLogsService: WorkspaceAuditLogsService,
  ) {}

  async findAll(user: AuthUser): Promise<WorkspaceBillingSubscriptionsResponseDto> {
    const companies = await this.prisma.company.findMany({
      where:
        user.role === AppRole.SUPER_ADMIN
          ? undefined
          : {
              memberships: {
                some: {
                  userId: user.id,
                  status: {
                    not: MembershipStatus.REMOVED,
                  },
                },
              },
            },
      include: WorkspaceBillingSubscriptionCompanyInclude,
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    const usageAddOns = await this.prisma.addOn.findMany(UsageAddOnPriceQuery);
    const mappedCompanies = companies.map((company) => mapWorkspaceBillingCompanySubscription(company, now, usageAddOns));
    const summary = buildWorkspaceBillingSubscriptionSummary(mappedCompanies);

    const paymentMethodsByExternalId = new Map<string, WorkspaceBillingPaymentMethodItemResponseDto>();
    for (const company of companies) {
      for (const method of company.billingPaymentMethods) {
        if (!paymentMethodsByExternalId.has(method.externalPaymentMethodId)) {
          paymentMethodsByExternalId.set(method.externalPaymentMethodId, mapWorkspaceBillingPaymentMethod(method));
        }
      }
    }

    return {
      summary,
      companies: mappedCompanies,
      paymentMethods: [...paymentMethodsByExternalId.values()],
      canRefund: user.role === AppRole.SUPER_ADMIN,
    };
  }

  async updatePaymentMethod(
    user: AuthUser,
    companyId: number,
    dto: UpdateWorkspaceBillingPaymentMethodDto,
  ): Promise<WorkspaceBillingCompanySubscriptionItemResponseDto> {
    await this.assertCanManageCompanyBilling(user, companyId);
    const company = await this.findCompanyWithSubscriptionOrThrow(companyId);
    const subscription = company.subscriptions[0];

    if (!subscription) {
      throw new BadRequestException('Company does not have an active subscription record.');
    }

    if (dto.billingMode === BillingMode.AUTO) {
      const paymentMethodId = dto.paymentMethodId?.trim();
      if (!paymentMethodId) {
        throw new BadRequestException('A payment method ID is required for auto renewal.');
      }

      const existingMethod =
        subscription.paymentMethods.find((method) => method.externalPaymentMethodId === paymentMethodId) ??
        company.billingPaymentMethods.find((method) => method.externalPaymentMethodId === paymentMethodId);

      await this.prisma.billingPaymentMethod.upsert({
        where: {
          externalPaymentMethodId: paymentMethodId,
        },
        update: {
          companyId,
          companySubscriptionId: subscription.id,
          ownerUserId: user.id,
          isDefault: true,
          brand: dto.brand ?? existingMethod?.brand ?? 'Card',
          last4: dto.last4 ?? existingMethod?.last4 ?? '0000',
          expMonth: dto.expMonth ?? existingMethod?.expMonth ?? null,
          expYear: dto.expYear ?? existingMethod?.expYear ?? null,
        },
        create: {
          companyId,
          companySubscriptionId: subscription.id,
          ownerUserId: user.id,
          billingProvider: BillingProvider.PAYMONGO,
          externalPaymentMethodId: paymentMethodId,
          type: 'card',
          brand: dto.brand ?? existingMethod?.brand ?? 'Card',
          last4: dto.last4 ?? existingMethod?.last4 ?? '0000',
          expMonth: dto.expMonth ?? existingMethod?.expMonth ?? null,
          expYear: dto.expYear ?? existingMethod?.expYear ?? null,
          isDefault: true,
        },
      });

      await this.prisma.billingPaymentMethod.updateMany({
        where: {
          companySubscriptionId: subscription.id,
          externalPaymentMethodId: {
            not: paymentMethodId,
          },
        },
        data: {
          isDefault: false,
        },
      });

      await this.prisma.companySubscription.update({
        where: {
          id: subscription.id,
        },
        data: {
          billingMode: BillingMode.AUTO,
          autoRenew: true,
          externalPaymentMethodId: paymentMethodId,
        },
      });
    } else {
      await this.prisma.billingPaymentMethod.updateMany({
        where: {
          companySubscriptionId: subscription.id,
        },
        data: {
          isDefault: false,
        },
      });

      await this.prisma.companySubscription.update({
        where: {
          id: subscription.id,
        },
        data: {
          billingMode: BillingMode.MANUAL,
          autoRenew: false,
          externalPaymentMethodId: null,
        },
      });
    }

    const updatedCompany = await this.findCompanyWithSubscriptionOrThrow(companyId);
    return mapWorkspaceBillingCompanySubscription(updatedCompany, new Date(), await this.prisma.addOn.findMany(UsageAddOnPriceQuery));
  }

  async unlinkPaymentMethod(user: AuthUser, companyId: number): Promise<WorkspaceBillingCompanySubscriptionItemResponseDto> {
    return this.updatePaymentMethod(user, companyId, {
      billingMode: BillingMode.MANUAL,
    });
  }

  async renewSubscription(user: AuthUser, companyId: number): Promise<WorkspaceBillingCompanySubscriptionItemResponseDto> {
    await this.assertCanManageCompanyBilling(user, companyId);
    const company = await this.findCompanyWithSubscriptionOrThrow(companyId);
    const subscription = company.subscriptions[0];

    if (!subscription) {
      throw new BadRequestException('Company does not have an active subscription record.');
    }

    if (subscription.billingMode !== BillingMode.AUTO || !subscription.externalPaymentMethodId) {
      throw new BadRequestException('Auto renewal requires an attached payment method.');
    }

    const now = new Date();
    const existingEnd = subscription.endsAt ?? subscription.nextBillingAt;
    const periodStart = existingEnd && existingEnd.getTime() > now.getTime() ? existingEnd : now;
    const periodEnd = this.advanceBillingPeriod(periodStart, subscription.billingCycle, subscription.planPrice);

    await this.prisma.companySubscription.update({
      where: {
        id: subscription.id,
      },
      data: {
        status: SubscriptionStatus.ACTIVE,
        currentPeriodStartAt: periodStart,
        nextBillingAt: periodEnd,
        endsAt: periodEnd,
        cancelAtPeriodEnd: false,
        canceledAt: null,
      },
    });

    await this.prisma.company.update({
      where: {
        id: companyId,
      },
      data: {
        status: CompanyStatus.ACTIVE,
        isActive: true,
      },
    });

    const updatedCompany = await this.findCompanyWithSubscriptionOrThrow(companyId);
    return mapWorkspaceBillingCompanySubscription(updatedCompany, now, await this.prisma.addOn.findMany(UsageAddOnPriceQuery));
  }

  async cancelSubscription(user: AuthUser, companyId: number): Promise<WorkspaceBillingCompanySubscriptionItemResponseDto> {
    await this.assertCanManageCompanyBilling(user, companyId);
    const company = await this.findCompanyWithSubscriptionOrThrow(companyId);
    const subscription = company.subscriptions[0];

    if (!subscription) {
      throw new BadRequestException('Company does not have an active subscription record.');
    }

    await this.prisma.companySubscription.update({
      where: {
        id: subscription.id,
      },
      data: {
        cancelAtPeriodEnd: true,
        canceledAt: new Date(),
        autoRenew: false,
        billingMode: BillingMode.MANUAL,
      },
    });

    const updatedCompany = await this.findCompanyWithSubscriptionOrThrow(companyId);
    return mapWorkspaceBillingCompanySubscription(updatedCompany, new Date(), await this.prisma.addOn.findMany(UsageAddOnPriceQuery));
  }

  async reactivateSubscription(user: AuthUser, companyId: number): Promise<WorkspaceBillingCompanySubscriptionItemResponseDto> {
    await this.assertCanManageCompanyBilling(user, companyId);
    const company = await this.findCompanyWithSubscriptionOrThrow(companyId);
    const subscription = company.subscriptions[0];

    if (!subscription) {
      throw new BadRequestException('Company does not have an active subscription record.');
    }

    const nextMode = subscription.externalPaymentMethodId ? BillingMode.AUTO : BillingMode.MANUAL;

    await this.prisma.companySubscription.update({
      where: {
        id: subscription.id,
      },
      data: {
        cancelAtPeriodEnd: false,
        canceledAt: null,
        billingMode: nextMode,
        autoRenew: nextMode === BillingMode.AUTO,
      },
    });

    const updatedCompany = await this.findCompanyWithSubscriptionOrThrow(companyId);
    return mapWorkspaceBillingCompanySubscription(updatedCompany, new Date(), await this.prisma.addOn.findMany(UsageAddOnPriceQuery));
  }

  async refundPayment(
    user: AuthUser,
    companyId: number,
    paymentAttemptId: number,
    dto: CreateBillingRefundDto,
  ): Promise<WorkspaceBillingCompanySubscriptionItemResponseDto> {
    await this.billingRefundService.refundPayment(user, companyId, paymentAttemptId, dto);
    return this.mapCompany(companyId);
  }

  async cancelUnitAddOn(user: AuthUser, companyId: number, unitId: number): Promise<WorkspaceBillingCompanySubscriptionItemResponseDto> {
    await this.assertCanManageCompanyBilling(user, companyId);

    const unit = await this.prisma.companyUnit.findUnique({ where: { id: unitId }, select: { companyId: true, isActive: true } });
    if (!unit || unit.companyId !== companyId || !unit.isActive) {
      throw new NotFoundException('Branch or satellite not found.');
    }

    await this.workspaceCompaniesService.deactivateUnit(user, unitId);
    return this.mapCompany(companyId);
  }

  async cancelUserAddOn(user: AuthUser, companyId: number, userId: number): Promise<WorkspaceBillingCompanySubscriptionItemResponseDto> {
    await this.assertCanManageCompanyBilling(user, companyId);

    const membership = await this.prisma.membership.findUnique({
      where: { userId_companyId: { userId, companyId } },
      select: { role: true, status: true, user: { select: { name: true } }, company: { select: { name: true } } },
    });
    if (!membership || membership.status === MembershipStatus.REMOVED) {
      throw new NotFoundException('User is not a member of this company.');
    }

    if (membership.role === MembershipRole.ADMIN) {
      const otherAdmins = await this.prisma.membership.count({
        where: { companyId, role: MembershipRole.ADMIN, status: { not: MembershipStatus.REMOVED }, userId: { not: userId } },
      });
      if (otherAdmins === 0) {
        throw new BadRequestException('Cannot remove the last company admin.');
      }
    }

    await this.prisma.membership.update({
      where: { userId_companyId: { userId, companyId } },
      data: { status: MembershipStatus.REMOVED },
    });

    await this.auditLogsService.record({
      actorUserId: user.id,
      action: 'DELETE',
      companyId,
      entityType: 'Membership',
      entityId: userId,
      metadata: {
        description: `${membership.user.name} was removed from ${membership.company.name} (user add-on cancelled).`,
        module: 'Billing & Subscription',
      },
    });

    return this.mapCompany(companyId);
  }

  private async mapCompany(companyId: number): Promise<WorkspaceBillingCompanySubscriptionItemResponseDto> {
    const company = await this.findCompanyWithSubscriptionOrThrow(companyId);
    return mapWorkspaceBillingCompanySubscription(company, new Date(), await this.prisma.addOn.findMany(UsageAddOnPriceQuery));
  }

  private async findCompanyWithSubscriptionOrThrow(companyId: number) {
    const company = await this.prisma.company.findUnique({
      where: {
        id: companyId,
      },
      include: WorkspaceBillingSubscriptionCompanyInclude,
    });

    if (!company) {
      throw new NotFoundException('Company not found.');
    }

    return company;
  }

  private async assertCanManageCompanyBilling(user: AuthUser, companyId: number) {
    if (user.role === AppRole.SUPER_ADMIN) {
      return;
    }

    const membership = await this.prisma.membership.findUnique({
      where: {
        userId_companyId: {
          userId: user.id,
          companyId,
        },
      },
      select: {
        role: true,
        status: true,
      },
    });

    if (!membership || membership.status === MembershipStatus.REMOVED || membership.role !== MembershipRole.ADMIN) {
      throw new ForbiddenException('Only company admins can manage billing.');
    }
  }

  private advanceBillingPeriod(start: Date, billingCycle: BillingCycle, planPrice?: { intervalCount: number; intervalUnit: BillingIntervalUnit } | null): Date {
    const next = new Date(start);

    if (planPrice) {
      if (planPrice.intervalUnit === BillingIntervalUnit.DAY) {
        next.setDate(next.getDate() + planPrice.intervalCount);
        return next;
      }

      if (planPrice.intervalUnit === BillingIntervalUnit.YEAR) {
        next.setFullYear(next.getFullYear() + planPrice.intervalCount);
        return next;
      }

      next.setMonth(next.getMonth() + planPrice.intervalCount);
      return next;
    }

    if (billingCycle === BillingCycle.YEARLY) {
      next.setFullYear(next.getFullYear() + 1);
      return next;
    }

    if (billingCycle === BillingCycle.QUARTERLY) {
      next.setMonth(next.getMonth() + 3);
      return next;
    }

    next.setMonth(next.getMonth() + 1);
    return next;
  }
}
