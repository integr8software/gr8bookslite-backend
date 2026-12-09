import { BadRequestException, ForbiddenException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { BillingPaymentAttemptStatus, BillingRefundStatus, Prisma } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { CreateBillingRefundDto } from '../dto/create-billing-refund.dto';
import { PaymongoRequestException, PaymongoService } from './paymongo.service';

type PaymongoRefundReason = 'duplicate' | 'fraudulent' | 'requested_by_customer' | 'others';
type PaymongoResource = { id?: string; attributes?: Record<string, unknown> };

function toRefundStatus(status: unknown): BillingRefundStatus {
  if (status === 'succeeded') return BillingRefundStatus.SUCCEEDED;
  if (status === 'failed') return BillingRefundStatus.FAILED;
  return BillingRefundStatus.PENDING;
}

@Injectable()
export class BillingRefundService {
  private readonly logger = new Logger(BillingRefundService.name);

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: CorePrismaService,
    private readonly paymongoService: PaymongoService,
  ) {}

  async refundPayment(
    user: AuthUser,
    companyId: number,
    paymentAttemptId: number,
    dto: CreateBillingRefundDto,
    options?: { onReserved?: (refundId: number) => Promise<void> },
  ): Promise<{ refundId: number }> {
    if (user.role !== AppRole.SUPER_ADMIN) {
      throw new ForbiddenException('Only super admins can issue refunds.');
    }

    // Reserve the amount as a PENDING row and commit before calling PayMongo, so the row lock is never held across the network call.
    const { attempt, refund } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM billing_payment_attempts WHERE id = ${paymentAttemptId} FOR UPDATE`;
      const attempt = await tx.billingPaymentAttempt.findUnique({ where: { id: paymentAttemptId }, include: { refunds: true } });

      if (!attempt || attempt.companyId !== companyId) {
        throw new NotFoundException('Payment not found.');
      }
      if (attempt.status !== BillingPaymentAttemptStatus.PAID) {
        throw new BadRequestException('Only paid payments can be refunded.');
      }

      const reserved = attempt.refunds.filter((row) => row.status !== BillingRefundStatus.FAILED).reduce((sum, row) => sum + row.amountInCents, 0);
      const remaining = attempt.amountInCents - reserved;
      if (dto.amountInCents > remaining) {
        throw new BadRequestException(`Refund exceeds the refundable balance of ${remaining} centavos.`);
      }

      const refund = await tx.billingRefund.create({
        data: {
          companyId,
          billingPaymentAttemptId: attempt.id,
          requestedByUserId: user.id,
          amountInCents: dto.amountInCents,
          currency: attempt.currency,
          reason: dto.reason,
          notes: dto.notes,
          status: BillingRefundStatus.PENDING,
        },
      });

      return { attempt, refund };
    });

    // Lets the caller link the reservation before PayMongo is called, so the link survives an unknown-outcome throw.
    try {
      await options?.onReserved?.(refund.id);
    } catch (error) {
      // Nothing was sent to PayMongo, so release the reservation instead of leaving it PENDING forever.
      await this.markFailed(refund.id, error instanceof Error ? error.message : 'Refund was not linked to its request.');
      throw error;
    }

    let paymentId: string | null;
    try {
      paymentId = attempt.externalPaymentId ?? (await this.resolvePaymentId(attempt.externalPaymentIntentId));
    } catch (error) {
      // No refund was sent yet, so releasing the reservation is safe.
      const message = error instanceof Error ? error.message : 'Could not look up the PayMongo payment.';
      await this.markFailed(refund.id, message);
      throw error instanceof PaymongoRequestException ? new BadRequestException(message) : error;
    }
    if (!paymentId) {
      const message = 'No PayMongo payment is linked to this record, so it cannot be refunded here.';
      await this.markFailed(refund.id, message);
      throw new BadRequestException(message);
    }

    let response: { data?: PaymongoResource } | null;
    try {
      response = await this.paymongoService.createRefund({
        paymentId,
        amountInCents: dto.amountInCents,
        reason: dto.reason.toLowerCase() as PaymongoRefundReason,
        notes: dto.notes,
        metadata: { billing_refund_id: String(refund.id), company_id: String(companyId) },
      });
    } catch (error) {
      // Only a 4xx is a definite rejection; a 5xx/gateway error may arrive after PayMongo already processed the refund.
      const status = error instanceof PaymongoRequestException ? (error.context?.status ?? 0) : 0;
      if (error instanceof PaymongoRequestException && status >= 400 && status <= 499) {
        await this.markFailed(refund.id, error.message);
        throw new BadRequestException(error.message);
      }
      // PayMongo may have processed the refund; keep the row PENDING (balance reserved) until the webhook settles it.
      this.logger.error(`Refund ${refund.id} outcome unknown: ${error instanceof Error ? error.message : String(error)}`);
      throw new InternalServerErrorException('Refund status is unknown; it will update when PayMongo confirms.');
    }

    // SUCCEEDED/FAILED are terminal: a webhook may already have settled this row while the call was in flight.
    await this.prisma.billingRefund.updateMany({
      where: { id: refund.id, status: BillingRefundStatus.PENDING },
      data: {
        externalRefundId: response?.data?.id ?? null,
        status: toRefundStatus(response?.data?.attributes?.status),
        rawProviderPayload: (response ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      },
    });
    return { refundId: refund.id };
  }

  private async resolvePaymentId(paymentIntentId: string | null): Promise<string | null> {
    if (!paymentIntentId) return null;
    const intent = (await this.paymongoService.retrievePaymentIntent(paymentIntentId)) as {
      data?: { attributes?: { payments?: Array<{ id?: string }> } };
    } | null;
    return intent?.data?.attributes?.payments?.[0]?.id ?? null;
  }

  private async markFailed(refundId: number, failureMessage: string) {
    await this.prisma.billingRefund.updateMany({
      where: { id: refundId, status: BillingRefundStatus.PENDING },
      data: { status: BillingRefundStatus.FAILED, failureMessage },
    });
  }

  async applyProviderRefundUpdate(refund: { id: string; status: string; payload: Record<string, unknown> }): Promise<boolean> {
    let row = await this.prisma.billingRefund.findUnique({ where: { externalRefundId: refund.id } });

    if (!row) {
      const attributes = (refund.payload.attributes ?? refund.payload) as Record<string, unknown>;
      const metadata = attributes.metadata as Record<string, unknown> | undefined;
      const localId = Number(metadata?.billing_refund_id);
      if (Number.isInteger(localId) && localId > 0) {
        const candidate = await this.prisma.billingRefund.findUnique({ where: { id: localId } });
        // Never re-point a row that is already linked to a different PayMongo refund.
        if (candidate && (candidate.externalRefundId === null || candidate.externalRefundId === refund.id)) row = candidate;
      }
    }

    if (!row) return false;

    // Only PENDING rows change status; SUCCEEDED/FAILED are terminal, so late or out-of-order webhooks cannot regress them.
    const { count } = await this.prisma.billingRefund.updateMany({
      where: { id: row.id, status: BillingRefundStatus.PENDING },
      data: { externalRefundId: refund.id, status: toRefundStatus(refund.status), rawProviderPayload: refund.payload as Prisma.InputJsonValue },
    });
    if (count === 0 && row.externalRefundId === null) {
      await this.prisma.billingRefund.updateMany({ where: { id: row.id, externalRefundId: null }, data: { externalRefundId: refund.id } });
    }
    return true;
  }
}
