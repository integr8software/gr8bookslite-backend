import { BadRequestException, HttpException, Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { BillingRefundStatus, BillingReturnRequestStatus } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { BillingRefundService } from '../../billing/services/billing-refund.service';
import { WorkspaceAuditLogsService } from '../../workspace/audit-logs/workspace-audit-logs.service';
import type { WorkspaceReturnRequestItemResponseDto } from '../../workspace/return-and-refund/dto/workspace-return-and-refund-response.dto';
import { toReturnRequestItems } from '../../workspace/return-and-refund/mappers/workspace-return-and-refund.mapper';
import { ReturnRequestInclude } from '../../workspace/return-and-refund/prisma/workspace-return-and-refund.include';
import { BillingReturnTargetService, type BillingReturnTarget } from '../../workspace/return-and-refund/services/billing-return-target.service';
import type { ApproveBillingReturnRequestDto, RejectBillingReturnRequestDto } from './dto/review-billing-return-request.dto';

// Super admins review return requests here; approval refunds through PayMongo and then removes the returned item.
@Injectable()
export class MasterRefundRequestsService {
  private readonly logger = new Logger(MasterRefundRequestsService.name);

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: CorePrismaService,
    private readonly targetService: BillingReturnTargetService,
    private readonly billingRefundService: BillingRefundService,
    private readonly auditLogsService: WorkspaceAuditLogsService,
  ) {}

  async list(status?: BillingReturnRequestStatus): Promise<WorkspaceReturnRequestItemResponseDto[]> {
    const rows = await this.prisma.billingReturnRequest.findMany({
      where: status ? { status } : {},
      include: ReturnRequestInclude,
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return toReturnRequestItems(this.prisma, rows);
  }

  async approve(user: AuthUser, id: number, dto: ApproveBillingReturnRequestDto): Promise<WorkspaceReturnRequestItemResponseDto> {
    await this.claim(user, id);
    const request = await this.prisma.billingReturnRequest.findUniqueOrThrow({ where: { id } });
    const target: BillingReturnTarget = {
      companyId: request.companyId,
      targetType: request.targetType,
      targetUserId: request.targetUserId,
      targetUnitId: request.targetUnitId,
    };

    try {
      await this.targetService.assertReturnable(this.prisma, target);
    } catch (error) {
      await this.releaseClaim(id);
      throw error;
    }

    let linkedRefundId: number | null = null;
    try {
      await this.billingRefundService.refundPayment(
        user,
        request.companyId,
        request.billingPaymentAttemptId,
        { amountInCents: dto.amountInCents, reason: request.reason, notes: dto.reviewNotes },
        {
          onReserved: async (refundId) => {
            await this.prisma.billingReturnRequest.updateMany({
              where: { id, status: BillingReturnRequestStatus.PENDING_REVIEW },
              data: {
                status: BillingReturnRequestStatus.APPROVED,
                billingRefundId: refundId,
                approvedAmountInCents: dto.amountInCents,
                reviewNotes: dto.reviewNotes,
              },
            });
            linkedRefundId = refundId;
          },
        },
      );
    } catch (error) {
      // 4xx (over-balance, PayMongo rejection, payment lookup) means no refund was sent. Otherwise the linked refund's
      // status decides: FAILED was released by refundPayment, so it is a definite failure too.
      const definite =
        linkedRefundId === null ||
        (error instanceof HttpException && error.getStatus() < 500) ||
        (await this.prisma.billingRefund.findUnique({ where: { id: linkedRefundId }, select: { status: true } }))?.status === BillingRefundStatus.FAILED;
      if (definite) {
        await this.prisma.billingReturnRequest.update({
          where: { id },
          data: {
            reviewedAt: null,
            reviewedByUserId: null,
            ...(linkedRefundId !== null
              ? { status: BillingReturnRequestStatus.PENDING_REVIEW, billingRefundId: null, approvedAmountInCents: null, reviewNotes: null }
              : {}),
          },
        });
        throw error;
      }
      // shortcut: a non-HTTP error with the refund still PENDING leaves the claim held (whether money moved is unknown); a super admin must check PayMongo and reset it manually.
      if (!(error instanceof InternalServerErrorException)) throw error;
      // An unknown outcome (500) may still settle as paid, so it continues like a success with refundStatus PENDING.
    }

    try {
      // Re-check: the target may have changed during the PayMongo call (e.g. the other admin was removed).
      await this.targetService.assertReturnable(this.prisma, target);
      await this.targetService.removeTarget(user, target);
    } catch (error) {
      this.logger.error(`Return request ${id} refunded but target removal failed: ${error instanceof Error ? error.message : String(error)}`);
      throw new InternalServerErrorException('Refund issued but the item could not be removed; remove it manually.');
    }

    await this.auditLogsService.record({
      actorUserId: user.id,
      action: 'UPDATE',
      companyId: request.companyId,
      entityType: 'BillingReturnRequest',
      entityId: id,
      metadata: { description: `Return request approved; refunded ${dto.amountInCents} centavos.`, module: 'Refund Requests' },
    });
    return this.loadItem(id);
  }

  async reject(user: AuthUser, id: number, dto: RejectBillingReturnRequestDto): Promise<WorkspaceReturnRequestItemResponseDto> {
    await this.claim(user, id);
    const request = await this.prisma.billingReturnRequest.update({
      where: { id },
      data: { status: BillingReturnRequestStatus.REJECTED, reviewNotes: dto.reviewNotes },
    });
    await this.auditLogsService.record({
      actorUserId: user.id,
      action: 'UPDATE',
      companyId: request.companyId,
      entityType: 'BillingReturnRequest',
      entityId: id,
      metadata: { description: 'Return request rejected.', module: 'Refund Requests' },
    });
    return this.loadItem(id);
  }

  // Atomic claim: only one reviewer (and no workspace cancel) can act on a request at a time.
  private async claim(user: AuthUser, id: number) {
    const { count } = await this.prisma.billingReturnRequest.updateMany({
      where: { id, status: BillingReturnRequestStatus.PENDING_REVIEW, reviewedAt: null },
      data: { reviewedAt: new Date(), reviewedByUserId: user.id },
    });
    if (count === 0) throw new BadRequestException('This request is no longer pending review.');
  }

  private async releaseClaim(id: number) {
    await this.prisma.billingReturnRequest.update({ where: { id }, data: { reviewedAt: null, reviewedByUserId: null } });
  }

  private async loadItem(id: number) {
    const row = await this.prisma.billingReturnRequest.findUniqueOrThrow({ where: { id }, include: ReturnRequestInclude });
    const [item] = await toReturnRequestItems(this.prisma, [row]);
    return item;
  }
}
