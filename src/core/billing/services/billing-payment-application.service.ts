import { Injectable, Logger } from '@nestjs/common';
import {
  BillingApplicationStatus,
  BillingMode,
  BillingPaymentAttemptStatus,
  BillingPaymentPurpose,
  CompanyStatus,
  SubscriptionInvoiceStatus,
  SubscriptionStatus,
} from '#gr8neo/prisma/core';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { applyScheduledAddOnCancellations } from '../utils/ScheduledAddOnCancellation.util';

@Injectable()
export class BillingPaymentApplicationService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  private readonly logger = new Logger(BillingPaymentApplicationService.name);

  constructor(private readonly prismaProvider: CorePrismaService) {}

  async applyPaidAttempt(attemptId: number) {
    const attempt = await this.prisma.billingPaymentAttempt.findUnique({
      where: { id: attemptId },
      include: {
        subscriptionInvoice: true,
        companySubscription: true,
        subscriptionPlanPrice: true,
      },
    });

    if (!attempt) {
      return {
        applied: false,
        reason: 'payment_attempt_not_found',
      };
    }

    if (attempt.applicationStatus === BillingApplicationStatus.APPLIED) {
      return {
        applied: true,
        reason: 'already_applied',
      };
    }

    if (attempt.status !== BillingPaymentAttemptStatus.PAID) {
      return {
        applied: false,
        reason: 'payment_not_confirmed',
      };
    }

    if (attempt.subscriptionInvoice.status !== SubscriptionInvoiceStatus.PAID) {
      return {
        applied: false,
        reason: 'invoice_not_paid',
      };
    }

    if (
      (attempt.subscriptionInvoice.totalAmountInCents ?? attempt.subscriptionInvoice.amountPaidInCents) !== attempt.amountInCents ||
      attempt.subscriptionInvoice.currency !== attempt.currency
    ) {
      await this.markApplicationFailed(attempt.id, 'Paid attempt amount or currency does not match its invoice.');
      return {
        applied: false,
        reason: 'amount_or_currency_mismatch',
      };
    }

    await this.prisma.billingPaymentAttempt.update({
      where: { id: attempt.id },
      data: {
        applicationStatus: BillingApplicationStatus.PROCESSING,
        applicationAttempts: { increment: 1 },
        lastApplicationAttemptAt: new Date(),
        applicationError: null,
      },
    });

    try {
      await this.prisma.$transaction(async (tx) => {
        const lockedAttempt = await tx.billingPaymentAttempt.findUniqueOrThrow({
          where: { id: attempt.id },
          include: {
            subscriptionInvoice: true,
            companySubscription: true,
            subscriptionPlanPrice: true,
          },
        });

        if (lockedAttempt.applicationStatus === BillingApplicationStatus.APPLIED) {
          return;
        }

        if (lockedAttempt.status !== BillingPaymentAttemptStatus.PAID) {
          throw new Error('Payment attempt is no longer paid.');
        }

        if (lockedAttempt.subscriptionInvoice.status !== SubscriptionInvoiceStatus.PAID) {
          throw new Error('Subscription invoice is no longer paid.');
        }

        const explicitPaidAt = lockedAttempt.confirmedAt ?? lockedAttempt.subscriptionInvoice.paidAt ?? null;
        const invoicePeriodStart = lockedAttempt.subscriptionInvoice.periodStartAt;
        const hasLaterPaidTimestamp = Boolean(explicitPaidAt && invoicePeriodStart && explicitPaidAt.getTime() > invoicePeriodStart.getTime());
        const periodStart = hasLaterPaidTimestamp && explicitPaidAt ? explicitPaidAt : (invoicePeriodStart ?? explicitPaidAt ?? new Date());
        const fallbackIntervalUnit = lockedAttempt.subscriptionInvoice.billingCycle === 'YEARLY' ? 'YEAR' : 'MONTH';
        const fallbackIntervalCount = lockedAttempt.subscriptionInvoice.billingCycle === 'QUARTERLY' ? 3 : 1;
        const periodEnd =
          !hasLaterPaidTimestamp && lockedAttempt.subscriptionInvoice.periodEndAt
            ? lockedAttempt.subscriptionInvoice.periodEndAt
            : this.addBillingInterval(periodStart, {
                intervalCount: lockedAttempt.subscriptionPlanPrice?.intervalCount ?? fallbackIntervalCount,
                intervalUnit: lockedAttempt.subscriptionPlanPrice?.intervalUnit ?? fallbackIntervalUnit,
              });

        // Add-ons are prorated against the existing period, so they must not move any period dates.
        const isAddOnPayment =
          lockedAttempt.purpose === BillingPaymentPurpose.ADDITIONAL_USER ||
          lockedAttempt.purpose === BillingPaymentPurpose.ADDITIONAL_BRANCH ||
          lockedAttempt.purpose === BillingPaymentPurpose.ADDITIONAL_SATELLITE ||
          lockedAttempt.purpose === BillingPaymentPurpose.RENEWAL_ADDON;

        if (tx.subscriptionInvoice?.update && lockedAttempt.subscriptionInvoiceId) {
          await tx.subscriptionInvoice.update({
            where: { id: lockedAttempt.subscriptionInvoiceId },
            data: isAddOnPayment
              ? { amountDueInCents: 0 }
              : {
                  amountDueInCents: 0,
                  periodStartAt: periodStart,
                  periodEndAt: periodEnd,
                },
          });
        }

        const isTrialPayment =
          lockedAttempt.purpose === BillingPaymentPurpose.ONBOARDING && Boolean(lockedAttempt.subscriptionInvoice.description?.toLowerCase().includes('trial'));
        const nextBillingCycle = lockedAttempt.subscriptionInvoice.billingCycle ?? lockedAttempt.subscriptionPlanPrice?.billingCycle;

        if (lockedAttempt.companySubscriptionId && !isAddOnPayment) {
          await tx.companySubscription.update({
            where: {
              id: lockedAttempt.companySubscriptionId,
            },
            data: {
              status: isTrialPayment ? SubscriptionStatus.TRIALING : SubscriptionStatus.ACTIVE,
              ...(lockedAttempt.subscriptionPlanId ? { subscriptionPlanId: lockedAttempt.subscriptionPlanId } : {}),
              ...(lockedAttempt.subscriptionPlanPriceId ? { subscriptionPlanPriceId: lockedAttempt.subscriptionPlanPriceId } : {}),
              ...(nextBillingCycle ? { billingCycle: nextBillingCycle } : {}),
              billingMode: BillingMode.MANUAL,
              autoRenew: false,
              currentPeriodStartAt: periodStart,
              nextBillingAt: periodEnd,
              endsAt: periodEnd,
              trialEndsAt: isTrialPayment ? periodEnd : null,
              externalPaymentMethodId: null,
              latestPaymentIntentId: lockedAttempt.externalPaymentIntentId ?? lockedAttempt.companySubscription?.latestPaymentIntentId,
            },
          });

          // A new period has started, so add-ons scheduled to end with the previous one go now.
          if (lockedAttempt.companyId) {
            await applyScheduledAddOnCancellations(tx, lockedAttempt.companyId, null);
          }
        }

        if (lockedAttempt.purpose === BillingPaymentPurpose.ONBOARDING) {
          await tx.userOnboardingDraft.updateMany({
            where: {
              provisionedCompanyId: lockedAttempt.companyId,
            },
            data: {
              billingCompletedAt: new Date(),
              paymentMethodReference: lockedAttempt.externalCheckoutSessionId ?? lockedAttempt.externalPaymentIntentId,
            },
          });
        } else if (lockedAttempt.purpose === BillingPaymentPurpose.ADDITIONAL_COMPANY && !lockedAttempt.companySubscriptionId) {
          // Additional-company checkout is paid before the company exists.
          // Company creation will attach the paid attempt to the new company.
        } else if (isAddOnPayment) {
          // The user/branch is created by the workspace flow, which consumes this paid attempt.
          this.logger.log(`Payment confirmed for ${lockedAttempt.purpose} attempt ${lockedAttempt.id} on company ${lockedAttempt.companyId}.`);
        } else {
          if (!lockedAttempt.companyId) {
            throw new Error('Paid payment attempt is not linked to a company.');
          }

          await tx.company.update({
            where: {
              id: lockedAttempt.companyId,
            },
            data: {
              status: CompanyStatus.ACTIVE,
              isActive: true,
            },
          });
        }

        await tx.billingPaymentAttempt.update({
          where: { id: lockedAttempt.id },
          data: {
            applicationStatus: BillingApplicationStatus.APPLIED,
            appliedAt: new Date(),
            applicationError: null,
          },
        });
      });

      return {
        applied: true,
        reason: 'applied',
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Payment application failed.';
      await this.markApplicationFailed(attempt.id, message);
      this.logger.error(`Failed to apply paid billing attempt ${attempt.id}: ${message}`);
      return {
        applied: false,
        reason: 'application_failed',
      };
    }
  }

  private async markApplicationFailed(attemptId: number, message: string) {
    await this.prisma.billingPaymentAttempt.update({
      where: { id: attemptId },
      data: {
        applicationStatus: BillingApplicationStatus.FAILED,
        applicationError: message,
        lastApplicationAttemptAt: new Date(),
      },
    });
  }

  private addBillingInterval(start: Date, input: { intervalCount: number; intervalUnit: 'DAY' | 'MONTH' | 'YEAR' }) {
    const end = new Date(start);

    if (input.intervalUnit === 'DAY') {
      end.setDate(end.getDate() + input.intervalCount);
      return end;
    }

    if (input.intervalUnit === 'YEAR') {
      end.setFullYear(end.getFullYear() + input.intervalCount);
      return end;
    }

    end.setMonth(end.getMonth() + input.intervalCount);
    return end;
  }
}
