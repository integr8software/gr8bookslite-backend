import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { BillingMode, BillingReturnTargetType, CompanyUnitType, MembershipRole, MembershipStatus, SubscriptionStatus } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { CorePrismaService } from '../../../../prisma/core-prisma.service';
import { WorkspaceAuditLogsService } from '../../audit-logs/workspace-audit-logs.service';
import { WorkspaceCompaniesService } from '../../companies/workspace-companies.service';

export type BillingReturnTarget = {
  companyId: number;
  targetType: BillingReturnTargetType;
  targetUserId?: number | null;
  targetUnitId?: number | null;
};

type ReturnDb = Pick<CorePrismaService['persistence'], 'membership' | 'companyUnit' | 'companySubscription'>;

const ReturnableSubscriptionStatuses: SubscriptionStatus[] = [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING, SubscriptionStatus.PAST_DUE];

// Validates and removes the item a return request gives back: a member seat, a branch/satellite, or the company subscription.
@Injectable()
export class BillingReturnTargetService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: CorePrismaService,
    private readonly workspaceCompaniesService: WorkspaceCompaniesService,
    private readonly auditLogsService: WorkspaceAuditLogsService,
  ) {}

  async assertReturnable(db: ReturnDb, target: BillingReturnTarget): Promise<{ label: string }> {
    switch (target.targetType) {
      case BillingReturnTargetType.USER: {
        const membership = await db.membership.findUnique({
          where: { userId_companyId: { userId: target.targetUserId ?? 0, companyId: target.companyId } },
          select: { role: true, status: true, user: { select: { name: true } } },
        });
        if (!membership || membership.status === MembershipStatus.REMOVED) {
          throw new NotFoundException('User is not a member of this company.');
        }
        if (membership.role === MembershipRole.ADMIN) {
          const otherAdmins = await db.membership.count({
            where: {
              companyId: target.companyId,
              role: MembershipRole.ADMIN,
              status: MembershipStatus.ACTIVE,
              // An admin already scheduled to end with the cycle cannot be the one who stays.
              cancelAtPeriodEnd: false,
              userId: { not: target.targetUserId ?? 0 },
            },
          });
          if (otherAdmins === 0) throw new BadRequestException('Cannot remove the last company admin.');
        }
        return { label: membership.user.name };
      }
      case BillingReturnTargetType.BRANCH:
      case BillingReturnTargetType.SATELLITE: {
        const unit = await db.companyUnit.findUnique({
          where: { id: target.targetUnitId ?? 0 },
          select: { companyId: true, isActive: true, type: true, name: true },
        });
        // Not-found checks first so another company's unit ids are never confirmed by a different error.
        if (!unit || unit.companyId !== target.companyId) throw new NotFoundException('Branch or satellite not found.');
        if (unit.type === CompanyUnitType.HEAD_OFFICE) throw new BadRequestException('Head office cannot be returned.');
        const expectedType = target.targetType === BillingReturnTargetType.BRANCH ? CompanyUnitType.BRANCH : CompanyUnitType.SATELLITE;
        if (!unit.isActive || unit.type !== expectedType) throw new NotFoundException('Branch or satellite not found.');
        return { label: unit.name };
      }
      default: {
        const subscription = await this.findCurrentSubscription(db, target.companyId);
        if (!subscription || !ReturnableSubscriptionStatuses.includes(subscription.status)) {
          throw new BadRequestException('This subscription is no longer active.');
        }
        return { label: 'Company subscription' };
      }
    }
  }

  async removeTarget(actor: AuthUser, target: BillingReturnTarget): Promise<void> {
    switch (target.targetType) {
      case BillingReturnTargetType.USER: {
        const userId = target.targetUserId ?? 0;
        await this.prisma.membership.update({
          where: { userId_companyId: { userId, companyId: target.companyId } },
          data: { status: MembershipStatus.REMOVED, cancelAtPeriodEnd: false },
        });
        await this.auditLogsService.record({
          actorUserId: actor.id,
          action: 'DELETE',
          companyId: target.companyId,
          entityType: 'Membership',
          entityId: userId,
          metadata: { description: 'User add-on returned; membership removed.', module: 'Return & Refund' },
        });
        return;
      }
      case BillingReturnTargetType.BRANCH:
      case BillingReturnTargetType.SATELLITE:
        await this.workspaceCompaniesService.deactivateUnit(actor, target.targetUnitId ?? 0);
        return;
      default: {
        const subscription = await this.findCurrentSubscription(this.prisma, target.companyId);
        if (!subscription) throw new BadRequestException('This subscription is no longer active.');
        const now = new Date();
        await this.prisma.companySubscription.update({
          where: { id: subscription.id },
          data: {
            status: SubscriptionStatus.CANCELED,
            canceledAt: now,
            endsAt: now,
            autoRenew: false,
            cancelAtPeriodEnd: false,
            billingMode: BillingMode.MANUAL,
          },
        });
        await this.auditLogsService.record({
          actorUserId: actor.id,
          action: 'UPDATE',
          companyId: target.companyId,
          entityType: 'CompanySubscription',
          entityId: subscription.id,
          metadata: { description: 'Subscription returned; ended immediately.', module: 'Return & Refund' },
        });
      }
    }
  }

  // Same ordering as the workspace billing include: latest start wins.
  private findCurrentSubscription(db: ReturnDb, companyId: number) {
    return db.companySubscription.findFirst({
      where: { companyId },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, status: true },
    });
  }
}
