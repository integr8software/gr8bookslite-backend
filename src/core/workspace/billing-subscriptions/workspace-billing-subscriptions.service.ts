import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  BillingCycle,
  BillingIntervalUnit,
  BillingMode,
  BillingProvider,
  CompanyStatus,
  CompanySubscriptionAddOnStatus,
  CompanyUnitType,
  MembershipRole,
  MembershipStatus,
  SubscriptionStatus,
} from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { applyScheduledAddOnCancellations } from '../../billing/utils/ScheduledAddOnCancellation.util';
import { WorkspaceAuditLogsService } from '../audit-logs/workspace-audit-logs.service';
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
import {
  WorkspaceBillingMembershipSelect,
  WorkspaceBillingSubscriptionCompanyInclude,
  WorkspaceBillingSubscriptionListInclude,
} from './prisma/workspace-billing-subscription.include';

@Injectable()
export class WorkspaceBillingSubscriptionsService {
  private get prisma() {
    return this.prismaProvider?.persistence ?? (this.prismaProvider as unknown as CorePrismaService['persistence']);
  }

  constructor(
    private readonly prismaProvider: CorePrismaService,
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
                  role: MembershipRole.ADMIN,
                  status: {
                    notIn: [MembershipStatus.REMOVED, MembershipStatus.INVITED],
                  },
                },
              },
            },
      include: WorkspaceBillingSubscriptionListInclude,
      orderBy: { createdAt: 'desc' },
    });

    // Same rule as assertCanManageCompanyBilling, resolved once for all companies.
    const billableCompanyIds =
      user.role === AppRole.SUPER_ADMIN
        ? companies.map((company) => company.id)
        : (
            await this.prisma.membership.findMany({
              where: { userId: user.id, role: MembershipRole.ADMIN, status: { notIn: [MembershipStatus.REMOVED, MembershipStatus.INVITED] } },
              select: { companyId: true },
            })
          ).map((membership) => membership.companyId);
    const billable = new Set(billableCompanyIds);
    const memberships =
      billable.size === 0
        ? []
        : await this.prisma.membership.findMany({
            where: { companyId: { in: [...billable] }, status: { not: MembershipStatus.REMOVED } },
            select: { companyId: true, ...WorkspaceBillingMembershipSelect },
            orderBy: [{ userId: 'asc' }],
          });

    const now = new Date();
    const usageAddOns = await this.prisma.addOn.findMany(UsageAddOnPriceQuery);
    const mappedCompanies = companies.map((company) => {
      const mapped = mapWorkspaceBillingCompanySubscription(
        { ...company, memberships: memberships.filter((membership) => membership.companyId === company.id) },
        now,
        usageAddOns,
      );
      return billable.has(company.id) ? mapped : { ...mapped, cancellableAddOns: { users: [], units: [], modules: [] } };
    });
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

    await this.prisma.$transaction(async (tx) => {
      await tx.companySubscription.update({
        where: { id: subscription.id },
        data: {
          status: SubscriptionStatus.ACTIVE,
          currentPeriodStartAt: periodStart,
          nextBillingAt: periodEnd,
          endsAt: periodEnd,
          cancelAtPeriodEnd: false,
          canceledAt: null,
        },
      });
      await tx.company.update({ where: { id: companyId }, data: { status: CompanyStatus.ACTIVE, isActive: true } });

      // Scheduled add-ons end when the new period starts. An early renewal starts it in the future, so the
      // PayMongo invoice.paid path applies them then instead.
      if (periodStart.getTime() <= now.getTime()) {
        await applyScheduledAddOnCancellations(tx, companyId, user.id, now);
      }
    });

    const updatedCompany = await this.findCompanyWithSubscriptionOrThrow(companyId);
    return mapWorkspaceBillingCompanySubscription(updatedCompany, now, await this.prisma.addOn.findMany(UsageAddOnPriceQuery));
  }

  // Add-on cancellation is end-of-cycle only: the item stays usable, is left out of the next renewal bill,
  // and is removed when the next period starts. No refund here; Return & Refund is the money path.
  async setUserCancelAtPeriodEnd(user: AuthUser, companyId: number, userId: number, cancelAtPeriodEnd: boolean) {
    await this.assertCanManageCompanyBilling(user, companyId);
    const where = { userId_companyId: { userId, companyId } };
    const membership = await this.prisma.membership.findUnique({ where, select: { role: true, status: true, user: { select: { name: true } } } });

    if (!membership || membership.status === MembershipStatus.REMOVED) {
      throw new NotFoundException('User is not a member of this company.');
    }

    if (cancelAtPeriodEnd) {
      const company = await this.prisma.company.findUnique({ where: { id: companyId }, select: { createdByUserId: true } });
      if (company?.createdByUserId === userId) {
        throw new BadRequestException("The company owner's seat is not a billable add-on.");
      }
    }

    if (cancelAtPeriodEnd && membership.role === MembershipRole.ADMIN) {
      const remainingAdmins = await this.prisma.membership.count({
        where: { companyId, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE, cancelAtPeriodEnd: false, userId: { not: userId } },
      });
      if (remainingAdmins === 0) {
        throw new BadRequestException('Cannot remove the last company admin.');
      }
    }

    await this.prisma.membership.update({ where, data: { cancelAtPeriodEnd } });
    return this.recordAddOnCancellationChange(user, companyId, 'Membership', userId, `User ${membership.user.name}`, cancelAtPeriodEnd);
  }

  async setUnitCancelAtPeriodEnd(user: AuthUser, companyId: number, unitId: number, cancelAtPeriodEnd: boolean) {
    await this.assertCanManageCompanyBilling(user, companyId);
    const unit = await this.prisma.companyUnit.findUnique({ where: { id: unitId }, select: { companyId: true, type: true, isActive: true, name: true } });

    // Not-found first so another company's unit ids are never confirmed by a different error.
    if (!unit || unit.companyId !== companyId) {
      throw new NotFoundException('Branch or satellite not found.');
    }
    if (unit.type === CompanyUnitType.HEAD_OFFICE) {
      throw new BadRequestException('Head office cannot be cancelled.');
    }
    if (!unit.isActive) {
      throw new NotFoundException('Branch or satellite not found.');
    }

    await this.prisma.companyUnit.update({ where: { id: unitId }, data: { cancelAtPeriodEnd } });
    return this.recordAddOnCancellationChange(user, companyId, 'CompanyUnit', unitId, `Unit ${unit.name}`, cancelAtPeriodEnd);
  }

  async setModuleCancelAtPeriodEnd(user: AuthUser, companyId: number, grantId: number, cancelAtPeriodEnd: boolean) {
    await this.assertCanManageCompanyBilling(user, companyId);
    const grant = await this.prisma.companySubscriptionAddOn.findFirst({
      where: { id: grantId, companySubscription: { companyId } },
      select: { status: true, addOn: { select: { name: true } } },
    });

    if (!grant || grant.status !== CompanySubscriptionAddOnStatus.ACTIVE) {
      throw new NotFoundException('Module add-on not found.');
    }

    await this.prisma.companySubscriptionAddOn.update({ where: { id: grantId }, data: { cancelAtPeriodEnd } });
    return this.recordAddOnCancellationChange(user, companyId, 'CompanySubscriptionAddOn', grantId, `Module ${grant.addOn.name}`, cancelAtPeriodEnd);
  }

  private async recordAddOnCancellationChange(
    user: AuthUser,
    companyId: number,
    entityType: string,
    entityId: number,
    label: string,
    cancelAtPeriodEnd: boolean,
  ): Promise<WorkspaceBillingCompanySubscriptionItemResponseDto> {
    await this.auditLogsService.record({
      actorUserId: user.id,
      action: 'UPDATE',
      companyId,
      entityType,
      entityId,
      metadata: {
        description: cancelAtPeriodEnd ? `${label} add-on scheduled to end with the billing cycle.` : `${label} add-on cancellation undone.`,
        module: 'Billing & Subscription',
      },
    });

    const updatedCompany = await this.findCompanyWithSubscriptionOrThrow(companyId);
    return mapWorkspaceBillingCompanySubscription(updatedCompany, new Date(), await this.prisma.addOn.findMany(UsageAddOnPriceQuery));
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

    if (
      !membership ||
      membership.status === MembershipStatus.REMOVED ||
      membership.status === MembershipStatus.INVITED ||
      membership.role !== MembershipRole.ADMIN
    ) {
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
