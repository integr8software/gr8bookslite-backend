import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import {
  BillingPaymentAttemptStatus,
  BillingPaymentPurpose,
  BillingReturnRequestStatus,
  BillingReturnTargetType,
  CompanyUnitType,
  MembershipRole,
  MembershipStatus,
  Prisma,
} from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import type { CreateBillingReturnRequestDto } from './dto/create-billing-return-request.dto';
import type { WorkspaceReturnAndRefundResponseDto, WorkspaceReturnRequestItemResponseDto } from './dto/workspace-return-and-refund-response.dto';
import {
  isWithinCurrentPeriod,
  mapReturnableItem,
  mapReturnRequest,
  refundableInCents,
  ReturnTargetTypeByPurpose,
  suggestedReturnForAttempt,
} from './mappers/workspace-return-and-refund.mapper';
import { ReturnableAttemptInclude, ReturnRequestInclude, type ReturnRequestRow } from './prisma/workspace-return-and-refund.include';
import { BillingReturnTargetService } from './services/billing-return-target.service';

const OpenRequestStatuses: BillingReturnRequestStatus[] = [BillingReturnRequestStatus.PENDING_REVIEW, BillingReturnRequestStatus.APPROVED];
const SubscriptionTargetTypes: BillingReturnTargetType[] = [BillingReturnTargetType.SUBSCRIPTION, BillingReturnTargetType.ADDITIONAL_COMPANY];

// Company admins ask for a return here; nothing is removed or refunded until a super admin approves.
@Injectable()
export class WorkspaceReturnAndRefundService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: CorePrismaService,
    private readonly targetService: BillingReturnTargetService,
  ) {}

  async findAll(user: AuthUser): Promise<WorkspaceReturnAndRefundResponseDto> {
    const adminships = await this.prisma.membership.findMany({
      where: { userId: user.id, role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE },
      select: { companyId: true, company: { select: { name: true } } },
    });
    if (adminships.length === 0) return { requests: [], returnableItems: [] };

    const companyIds = adminships.map((row) => row.companyId);
    const companyNames = new Map(adminships.map((row) => [row.companyId, row.company.name]));
    const now = new Date();

    const [requestRows, attempts] = await Promise.all([
      this.prisma.billingReturnRequest.findMany({ where: { companyId: { in: companyIds } }, include: ReturnRequestInclude, orderBy: { createdAt: 'desc' } }),
      this.prisma.billingPaymentAttempt.findMany({
        where: {
          companyId: { in: companyIds },
          status: BillingPaymentAttemptStatus.PAID,
          purpose: { in: Object.keys(ReturnTargetTypeByPurpose) as BillingPaymentPurpose[] },
        },
        include: ReturnableAttemptInclude,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const [requests, targetsByCompany, currentSubscriptionIds] = await Promise.all([
      this.toItems(requestRows),
      this.loadTargets(companyIds, attempts.length > 0),
      this.loadCurrentSubscriptionIds(companyIds, attempts.length > 0),
    ]);
    const claimed = new Set(requestRows.filter((row) => OpenRequestStatuses.includes(row.status)).map((row) => row.billingPaymentAttemptId));

    const returnableItems = attempts
      .filter(
        (attempt) =>
          refundableInCents(attempt) > 0 && !claimed.has(attempt.id) && isWithinCurrentPeriod(attempt, currentSubscriptionIds.get(attempt.companyId), now),
      )
      .map((attempt) => {
        const targetType = ReturnTargetTypeByPurpose[attempt.purpose] as BillingReturnTargetType;
        const targets = targetsByCompany.get(`${attempt.companyId}:${targetType}`) ?? [];
        return mapReturnableItem(attempt, companyNames.get(attempt.companyId) ?? '', targetType, targets, now);
      });

    return { requests, returnableItems };
  }

  async create(user: AuthUser, dto: CreateBillingReturnRequestDto): Promise<WorkspaceReturnRequestItemResponseDto> {
    if (user.role === AppRole.SUPER_ADMIN) {
      throw new ForbiddenException('Return requests are submitted by company admins.');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Lock the payment so two concurrent requests cannot both claim it (same pattern as BillingRefundService).
        await tx.$queryRaw`SELECT id FROM billing_payment_attempts WHERE id = ${dto.paymentAttemptId} FOR UPDATE`;
        const attempt = await tx.billingPaymentAttempt.findUnique({ where: { id: dto.paymentAttemptId }, include: ReturnableAttemptInclude });
        if (!attempt) throw new NotFoundException('Payment not found.');
        await this.assertCompanyAdmin(tx, user.id, attempt.companyId, 'Payment not found.');

        if (attempt.status !== BillingPaymentAttemptStatus.PAID) throw new BadRequestException('Only paid payments can be returned.');
        if (refundableInCents(attempt) <= 0) throw new BadRequestException('This payment has nothing left to refund.');
        if (ReturnTargetTypeByPurpose[attempt.purpose] !== dto.targetType) throw new BadRequestException('This payment does not cover the selected item.');

        const needsUnit = dto.targetType === BillingReturnTargetType.BRANCH || dto.targetType === BillingReturnTargetType.SATELLITE;
        const targetUserId = dto.targetType === BillingReturnTargetType.USER ? (dto.targetUserId ?? null) : null;
        const targetUnitId = needsUnit ? (dto.targetUnitId ?? null) : null;
        if ((dto.targetType === BillingReturnTargetType.USER && !targetUserId) || (needsUnit && !targetUnitId)) {
          throw new BadRequestException('Select the user or branch to return.');
        }

        const current = await tx.companySubscription.findFirst({
          where: { companyId: attempt.companyId },
          orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
          select: { id: true },
        });
        if (!isWithinCurrentPeriod(attempt, current?.id, new Date())) throw new BadRequestException('This payment is outside the current billing period.');

        const open = await tx.billingReturnRequest.findFirst({
          where: { billingPaymentAttemptId: attempt.id, status: { in: OpenRequestStatuses } },
          select: { id: true },
        });
        if (open) throw new ConflictException('This payment already has a return request.');

        const { label } = await this.targetService.assertReturnable(tx, {
          companyId: attempt.companyId,
          targetType: dto.targetType,
          targetUserId,
          targetUnitId,
        });
        const row = await tx.billingReturnRequest.create({
          data: {
            companyId: attempt.companyId,
            billingPaymentAttemptId: attempt.id,
            requestedByUserId: user.id,
            targetType: dto.targetType,
            targetUserId,
            targetUnitId,
            reason: dto.reason,
            notes: dto.notes,
            suggestedAmountInCents: suggestedReturnForAttempt(attempt, new Date()),
          },
          include: ReturnRequestInclude,
        });
        return mapReturnRequest(row, label);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A return request for this item is already pending.');
      }
      throw error;
    }
  }

  async cancel(user: AuthUser, requestId: number): Promise<WorkspaceReturnRequestItemResponseDto> {
    if (user.role === AppRole.SUPER_ADMIN) {
      throw new ForbiddenException('Return requests are submitted by company admins.');
    }

    const row = await this.prisma.billingReturnRequest.findUnique({ where: { id: requestId }, include: ReturnRequestInclude });
    if (!row) throw new NotFoundException('Return request not found.');
    await this.assertCompanyAdmin(this.prisma, user.id, row.companyId, 'Return request not found.');
    if (row.status !== BillingReturnRequestStatus.PENDING_REVIEW) throw new BadRequestException('Only pending return requests can be withdrawn.');

    // Conditional update so a reviewer acting at the same moment wins.
    const { count } = await this.prisma.billingReturnRequest.updateMany({
      where: { id: requestId, status: BillingReturnRequestStatus.PENDING_REVIEW },
      data: { status: BillingReturnRequestStatus.CANCELED },
    });
    if (count === 0) throw new BadRequestException('Only pending return requests can be withdrawn.');

    const [item] = await this.toItems([{ ...row, status: BillingReturnRequestStatus.CANCELED }]);
    return item;
  }

  // Unknown company and non-member look the same, so other companies' records are not revealed.
  private async assertCompanyAdmin(db: Pick<CorePrismaService['persistence'], 'membership'>, userId: number, companyId: number, notFoundMessage: string) {
    const membership = await db.membership.findUnique({ where: { userId_companyId: { userId, companyId } }, select: { role: true, status: true } });
    if (!membership || membership.status === MembershipStatus.REMOVED) throw new NotFoundException(notFoundMessage);
    if (membership.role !== MembershipRole.ADMIN || membership.status !== MembershipStatus.ACTIVE) {
      throw new ForbiddenException('Only company admins can manage billing.');
    }
  }

  // Labels are looked up by id so they survive the target being removed after approval.
  private async toItems(rows: ReturnRequestRow[]): Promise<WorkspaceReturnRequestItemResponseDto[]> {
    const userIds = rows.flatMap((row) => (row.targetUserId ? [row.targetUserId] : []));
    const unitIds = rows.flatMap((row) => (row.targetUnitId ? [row.targetUnitId] : []));
    const [users, units]: { id: number; name: string }[][] = await Promise.all([
      userIds.length ? this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
      unitIds.length ? this.prisma.companyUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, name: true } }) : [],
    ]);
    const userNames = new Map(users.map((row) => [row.id, row.name]));
    const unitNames = new Map(units.map((row) => [row.id, row.name]));

    return rows.map((row) => {
      const label = SubscriptionTargetTypes.includes(row.targetType)
        ? 'Company subscription'
        : ((row.targetUserId ? userNames.get(row.targetUserId) : unitNames.get(row.targetUnitId ?? 0)) ?? 'Removed item');
      return mapReturnRequest(row, label);
    });
  }

  // Same ordering as BillingReturnTargetService.findCurrentSubscription: latest start wins.
  private async loadCurrentSubscriptionIds(companyIds: number[], needed: boolean) {
    const result = new Map<number, number>();
    if (!needed) return result;
    const subscriptions = await this.prisma.companySubscription.findMany({
      where: { companyId: { in: companyIds } },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, companyId: true },
    });
    for (const subscription of subscriptions) if (!result.has(subscription.companyId)) result.set(subscription.companyId, subscription.id);
    return result;
  }

  // Keyed `${companyId}:${targetType}`; subscription types have no selectable targets.
  private async loadTargets(companyIds: number[], needed: boolean) {
    const result = new Map<string, { id: number; label: string }[]>();
    if (!needed) return result;
    const push = (companyId: number, type: BillingReturnTargetType, id: number, label: string) => {
      const key = `${companyId}:${type}`;
      result.set(key, [...(result.get(key) ?? []), { id, label }]);
    };

    const [members, units] = await Promise.all([
      this.prisma.membership.findMany({
        where: { companyId: { in: companyIds }, status: MembershipStatus.ACTIVE },
        select: { companyId: true, user: { select: { id: true, name: true } } },
        orderBy: { user: { name: 'asc' } },
      }),
      this.prisma.companyUnit.findMany({
        where: { companyId: { in: companyIds }, isActive: true, type: { in: [CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] } },
        select: { id: true, companyId: true, name: true, type: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    for (const member of members) push(member.companyId, BillingReturnTargetType.USER, member.user.id, member.user.name);
    for (const unit of units) {
      push(unit.companyId, unit.type === CompanyUnitType.BRANCH ? BillingReturnTargetType.BRANCH : BillingReturnTargetType.SATELLITE, unit.id, unit.name);
    }
    return result;
  }
}
