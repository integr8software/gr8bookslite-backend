import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ConfigService } from '@nestjs/config';
import {
  BillingMode,
  BillingPaymentPurpose,
  BillingApplicationStatus,
  BillingPaymentAttemptStatus,
  BillingCycle,
  BillingProvider,
  CompanyStatus,
  CompanySubscriptionAddOnStatus,
  CompanyUnitType,
  MembershipRole,
  MembershipStatus,
  Prisma,
  SubscriptionInvoiceStatus,
  SubscriptionPlanScope,
  SubscriptionStatus,
  SubscriptionUsageMetric,
} from '#gr8neo/prisma/core';
import type { Cache } from 'cache-manager';
import { AppRole } from '../../common/enums/app-role.enum';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { normalizeEmail } from '../../common/utils/email.util';
import { resolveOwnerRecipients } from '../../common/utils/owner-recipients.util';
import { AuthMailService } from '../auth/services/auth-mail.service';
import { CorePrismaService } from '../../prisma/core-prisma.service';
import { mapBillingPlan } from './mappers/BillingPlan.mapper';
import { mapCompanySubscription } from './mappers/CompanySubscription.mapper';
import { AttachCompanySubscriptionPaymentMethodDto } from './dto/attach-company-subscription-payment-method.dto';
import { CancelCompanySubscriptionDto } from './dto/cancel-company-subscription.dto';
import { AddOnChargeDto, AddOnChargeResponseDto, AddOnPurpose, AddOnPurposes, AddOnQuoteDto } from './dto/add-on-quote.dto';
import { CreateManualCheckoutSessionDto } from './dto/create-manual-checkout-session.dto';
import {
  calculateMetricAddOnQuote,
  calculateModuleAddOns,
  calculateProratedAddOnCharge,
  getBillingCycleMonthMultiplier,
  isUsageAddOnPurchasable,
  UsageAddOnPriceQuery,
} from '../workspace/billing-subscriptions/utils/billing-quote.util';
import { SubscribeCompanyDto } from './dto/subscribe-company.dto';
import { PaymongoRequestException, PaymongoService } from './services/paymongo.service';
import { BillingPaymentApplicationService } from './services/billing-payment-application.service';
import { companySubscriptionDetailsInclude } from './utils/BillingPrisma.util';
import {
  readFirstProviderArrayObject,
  readProviderNumber,
  readProviderObject,
  readProviderResponseAttributes,
  readProviderResponseData,
  readProviderString,
  readProviderUnixDate,
} from './utils/ProviderPayload.util';
import { mapProviderSubscriptionStatus } from './utils/SubscriptionStatus.util';

@Injectable()
export class BillingService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  private readonly logger = new Logger(BillingService.name);

  constructor(
    private readonly prismaProvider: CorePrismaService,
    private readonly paymongoService: PaymongoService,
    private readonly paymentApplicationService: BillingPaymentApplicationService,
    private readonly configService: ConfigService,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
    private readonly authMailService: AuthMailService,
  ) {}

  async listPlans(scope?: string) {
    const normalizedScope = this.normalizePlanScope(scope);
    const cacheKey = `billing:plans:${normalizedScope ?? 'all'}`;

    return this.cacheManager.wrap(
      cacheKey,
      async () => {
        const plans = await this.prisma.subscriptionPlan.findMany({
          where: {
            isActive: true,
            ...(normalizedScope ? (normalizedScope === SubscriptionPlanScope.ALL ? {} : { scope: { in: [normalizedScope, SubscriptionPlanScope.ALL] } }) : {}),
          },
          include: {
            prices: {
              where: { isActive: true },
              orderBy: [{ billingCycle: 'asc' }],
            },
            usageRules: {
              where: { isActive: true },
              orderBy: [{ metric: 'asc' }],
            },
            discountTiers: {
              where: { isActive: true },
              orderBy: [{ metric: 'asc' }, { thresholdCount: 'asc' }],
            },
            systems: {
              include: {
                system: {
                  include: {
                    modules: {
                      include: { module: true },
                      where: { isActive: true, module: { isActive: true } },
                    },
                  },
                },
              },
            },
          },
          orderBy: [{ scope: 'asc' }, { id: 'asc' }],
        });

        return {
          plans: plans.map(mapBillingPlan),
        };
      },
      10 * 60 * 1000,
    );
  }
  async getSubscriptionSetup(user: AuthUser, scope?: string) {
    const [plansResponse, subscriptionResponse] = await Promise.all([this.listPlans(scope), this.getCurrentSubscription(user)]);

    return {
      ...plansResponse,
      ...subscriptionResponse,
    };
  }

  private normalizePlanScope(scope?: string) {
    if (!scope?.trim()) {
      return undefined;
    }

    const normalizedScope = scope.trim().toUpperCase() as SubscriptionPlanScope;

    if (!Object.values(SubscriptionPlanScope).includes(normalizedScope)) {
      throw new BadRequestException('Selected plan scope is invalid.');
    }

    return normalizedScope;
  }

  async getCurrentSubscription(user: AuthUser) {
    const companyId = this.getCompanyId(user);

    const subscription = await this.prisma.companySubscription.findFirst({
      where: {
        companyId,
      },
      include: companySubscriptionDetailsInclude,
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    });

    return {
      subscription: subscription ? mapCompanySubscription(subscription) : null,
    };
  }

  async listPaymentMethods(user: AuthUser) {
    const paymentMethods = await this.prisma.billingPaymentMethod.findMany({
      where: {
        ownerUserId: user.id,
      },
      include: {
        company: {
          select: {
            id: true,
            name: true,
          },
        },
        companySubscription: {
          select: {
            id: true,
            status: true,
            plan: {
              select: {
                code: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });

    return {
      paymentMethods: paymentMethods.map((paymentMethod) => ({
        id: paymentMethod.id,
        ownerUserId: paymentMethod.ownerUserId,
        type: paymentMethod.type,
        brand: paymentMethod.brand,
        last4: paymentMethod.last4,
        expMonth: paymentMethod.expMonth,
        expYear: paymentMethod.expYear,
        isDefault: paymentMethod.isDefault,
        externalPaymentMethodId: paymentMethod.externalPaymentMethodId,
        company: {
          id: paymentMethod.company.id,
          name: paymentMethod.company.name,
        },
        subscription: paymentMethod.companySubscription
          ? {
              id: paymentMethod.companySubscription.id,
              status: paymentMethod.companySubscription.status,
              plan: {
                code: paymentMethod.companySubscription.plan.code,
                name: paymentMethod.companySubscription.plan.name,
              },
            }
          : null,
      })),
    };
  }

  async subscribeCompany(user: AuthUser, dto: SubscribeCompanyDto) {
    const companyId = this.getCompanyId(user);
    this.assertCompanyAdmin(user);

    return this.prepareCompanySubscription({
      companyId,
      ownerUserId: user.id,
      planCode: dto.planCode,
      billingCycle: dto.billingCycle,
    });
  }

  async createManualCheckoutSession(user: AuthUser, dto: CreateManualCheckoutSessionDto) {
    // Pays the company's open renewal add-on invoice (AUTO renewals cannot charge the extras off-session).
    const openRenewalAddOn =
      dto.purpose === BillingPaymentPurpose.RENEWAL_ADDON ? await this.resolveOpenRenewalAddOnCheckoutContext(user, dto.companyId) : null;
    const addOn = !openRenewalAddOn && this.isAddOnPurpose(dto.purpose) ? await this.resolveAddOnCheckoutContext(user, dto.purpose, dto.companyId) : null;
    const context = openRenewalAddOn ?? addOn ?? (await this.resolveManualCheckoutContext(user, dto));
    const { company, plan, planPrice } = context;
    const billingCycle = openRenewalAddOn ? openRenewalAddOn.billingCycle : addOn ? addOn.billingCycle : (dto.billingCycle as BillingCycle);
    const shouldDeferAdditionalCompanySubscription = dto.purpose === BillingPaymentPurpose.ADDITIONAL_COMPANY;
    // Add-ons bill against the existing subscription; never create or reset one for them.
    const subscription: { id: number } | null = openRenewalAddOn
      ? openRenewalAddOn.subscription
      : addOn
        ? addOn.subscription
        : shouldDeferAdditionalCompanySubscription
          ? null
          : await this.ensureManualCompanySubscription({
              companyId: company.id,
              ownerUserId: user.id,
              planId: plan.id,
              planPriceId: planPrice.id,
              billingCycle,
            });
    const isPaidTrialOnboarding = dto.purpose === BillingPaymentPurpose.ONBOARDING && (plan.trialDays ?? 0) > 0 && (plan.trialPriceInCents ?? 0) > 0;

    // A renewal bills the plan plus the company's usage and module add-ons, matching the Billing page total.
    const renewalAddOnsInCents =
      !addOn && subscription && dto.purpose === BillingPaymentPurpose.RENEWAL
        ? await this.calculateRenewalAddOnsInCents({ companyId: company.id, subscriptionId: subscription.id, planId: plan.id, billingCycle })
        : 0;

    const periodStart = new Date();
    const periodEnd = addOn
      ? addOn.quote.periodEnd
      : isPaidTrialOnboarding
        ? this.addBillingInterval(periodStart, {
            intervalCount: plan.trialDays,
            intervalUnit: 'DAY',
          })
        : this.addBillingInterval(periodStart, {
            intervalCount: planPrice.intervalCount,
            intervalUnit: planPrice.intervalUnit,
          });
    const invoice = openRenewalAddOn
      ? openRenewalAddOn.invoice
      : await this.ensureManualSubscriptionInvoice({
          companyId: company.id,
          ownerUserId: user.id,
          companySubscriptionId: subscription?.id ?? null,
          subscriptionPlanId: plan.id,
          subscriptionPlanPriceId: planPrice.id,
          purpose: dto.purpose,
          billingCycle,
          planCode: plan.code,
          planName: plan.name,
          description: addOn
            ? this.describeAddOnCharge(dto.purpose, periodStart, addOn.quote.periodEnd)
            : isPaidTrialOnboarding
              ? `${plan.name} ${plan.trialDays}-day trial manual payment`
              : `${plan.name} ${this.getBillingCycleLabel(billingCycle)} manual payment${renewalAddOnsInCents > 0 ? ' including add-ons' : ''}`,
          amountInCents: addOn ? addOn.quote.amountInCents : isPaidTrialOnboarding ? plan.trialPriceInCents : planPrice.priceInCents + renewalAddOnsInCents,
          currency: plan.currency,
          periodStart,
          periodEnd,
        });
    const reusableAttempt = await this.findReusableManualCheckoutAttempt(invoice.id);

    if (reusableAttempt?.externalCheckoutSessionId) {
      const canReuseAttempt = await this.ensureReusableCheckoutAttemptStillExists(reusableAttempt);
      const checkoutUrl = canReuseAttempt ? this.getCheckoutUrlFromProviderPayload(reusableAttempt.rawProviderPayload) : null;

      if (checkoutUrl) {
        return {
          paymentAttemptId: reusableAttempt.id,
          paymentRequestId: reusableAttempt.id,
          checkoutSessionId: reusableAttempt.externalCheckoutSessionId,
          checkoutUrl,
          status: reusableAttempt.status,
        };
      }
    }

    const paymentAttempt = await this.createManualPaymentAttempt({
      invoiceId: invoice.id,
      companyId: company.id,
      ownerUserId: user.id,
      companySubscriptionId: subscription?.id ?? null,
      subscriptionPlanId: plan.id,
      subscriptionPlanPriceId: planPrice.id,
      purpose: dto.purpose,
      amountInCents: invoice.totalAmountInCents ?? planPrice.priceInCents,
      currency: invoice.currency,
      successUrl: dto.successUrl,
      cancelUrl: dto.cancelUrl,
      billingCycle,
      planCode: plan.code,
    });
    const successUrl = this.withQueryParams(dto.successUrl, {
      paymentAttemptId: String(paymentAttempt.id),
      paymentRequestId: String(paymentAttempt.id),
      status: 'success',
    });
    const cancelUrl = this.withQueryParams(dto.cancelUrl, {
      paymentAttemptId: String(paymentAttempt.id),
      paymentRequestId: String(paymentAttempt.id),
      status: 'cancelled',
    });
    const metadata = {
      billing_mode: BillingMode.MANUAL,
      payment_purpose: dto.purpose,
      environment: this.configService.get<string>('APP_ENV') ?? 'unknown',
      company_id: company.id,
      owner_user_id: user.id,
      subscription_plan_id: plan.id,
      subscription_plan_code: plan.code,
      subscription_plan_price_id: planPrice.id,
      billing_cycle: billingCycle,
      company_subscription_id: subscription?.id ?? null,
      ...(addOn
        ? {
            addon_purpose: dto.purpose,
            proration_period_start: periodStart.toISOString(),
            proration_period_end: addOn.quote.periodEnd.toISOString(),
          }
        : {}),
      local_payment_attempt_id: paymentAttempt.id,
      local_payment_request_id: paymentAttempt.id,
      local_invoice_id: invoice.id,
    };

    let checkoutSession: unknown;

    try {
      checkoutSession = await this.paymongoService.createCheckoutSession({
        amountInCents: paymentAttempt.amountInCents,
        currency: paymentAttempt.currency,
        description: invoice.description ?? `${plan.name} manual payment`,
        lineItemName: addOn || openRenewalAddOn ? (invoice.description ?? 'Add-ons') : `${plan.name} (${this.getBillingCycleLabel(billingCycle)})`,
        metadata,
        referenceNumber: `GBN-${paymentAttempt.id}`,
        successUrl,
        cancelUrl,
      });
    } catch (error) {
      await this.prisma.billingPaymentAttempt.update({
        where: { id: paymentAttempt.id },
        data: {
          status: BillingPaymentAttemptStatus.FAILED,
          failedAt: new Date(),
          applicationError: error instanceof Error ? `Checkout creation failed: ${error.message}` : 'Checkout creation failed.',
        },
      });
      throw error;
    }

    const checkoutData = readProviderResponseData(checkoutSession as Record<string, unknown>);
    const checkoutAttributes = readProviderResponseAttributes(checkoutData);
    const checkoutSessionId = readProviderString(checkoutData.id);
    const checkoutUrl = readProviderString(checkoutAttributes.checkout_url) ?? readProviderString(checkoutAttributes.url);

    if (!checkoutSessionId || !checkoutUrl) {
      throw new BadRequestException('PayMongo checkout session response did not include a checkout URL.');
    }

    await this.prisma.billingPaymentAttempt.update({
      where: {
        id: paymentAttempt.id,
      },
      data: {
        externalCheckoutSessionId: checkoutSessionId,
        status: BillingPaymentAttemptStatus.AWAITING_PAYMENT,
        successUrl,
        cancelUrl,
        metadata,
        rawProviderPayload: checkoutSession as Prisma.InputJsonValue,
      },
    });

    return {
      paymentAttemptId: paymentAttempt.id,
      paymentRequestId: paymentAttempt.id,
      checkoutSessionId,
      checkoutUrl,
      status: BillingPaymentAttemptStatus.AWAITING_PAYMENT,
    };
  }

  async syncManualPaymentAttemptWithProvider(paymentAttemptId: number) {
    const attempt = await this.prisma.billingPaymentAttempt.findUnique({
      where: { id: paymentAttemptId },
      include: {
        subscriptionInvoice: true,
      },
    });

    if (!attempt || attempt.status === BillingPaymentAttemptStatus.PAID) {
      return attempt;
    }

    if (!attempt.externalCheckoutSessionId) {
      return attempt.externalPaymentIntentId ? this.syncPaymentIntentAttempt(attempt) : attempt;
    }

    try {
      const checkoutSession = await this.paymongoService.retrieveCheckoutSession(attempt.externalCheckoutSessionId);
      const checkoutData = readProviderResponseData(checkoutSession);
      const checkoutAttributes = readProviderResponseAttributes(checkoutData);
      const payments = readFirstProviderArrayObject(checkoutAttributes.payments);
      const paymentAttributes = readProviderObject(payments?.attributes);
      const paymentStatus = readProviderString(paymentAttributes?.status);
      const sessionStatus = readProviderString(checkoutAttributes.status);
      const isPaid = paymentStatus === 'paid' || sessionStatus === 'paid';

      if (isPaid) {
        const now = new Date();
        const providerPaymentIntentId =
          readProviderString(readProviderObject(checkoutAttributes.payment_intent)?.id) ?? readProviderString(paymentAttributes?.payment_intent_id);
        const providerPaymentId = readProviderString(payments?.id);

        const paymentSource = readProviderObject(paymentAttributes?.source);
        const resolvedPaymentMethodType =
          readProviderString(checkoutAttributes.payment_method_used) ??
          readProviderString(paymentSource?.type) ??
          readProviderString(checkoutAttributes.payment_method_type) ??
          readProviderString(paymentAttributes?.payment_method_type);

        await this.prisma.$transaction(async (tx) => {
          await tx.subscriptionInvoice.update({
            where: { id: attempt.subscriptionInvoiceId },
            data: {
              status: SubscriptionInvoiceStatus.PAID,
              amountDueInCents: 0,
              amountPaidInCents: attempt.amountInCents,
              paidAt: now,
              finalizedAt: now,
              externalPaymentIntentId: providerPaymentIntentId,
              rawProviderPayload: checkoutSession as Prisma.InputJsonValue,
            },
          });

          await tx.billingPaymentAttempt.update({
            where: { id: attempt.id },
            data: {
              status: BillingPaymentAttemptStatus.PAID,
              applicationStatus:
                attempt.applicationStatus === BillingApplicationStatus.APPLIED ? BillingApplicationStatus.APPLIED : BillingApplicationStatus.PENDING,
              externalPaymentIntentId: providerPaymentIntentId,
              externalPaymentId: providerPaymentId,
              paymentMethodType: resolvedPaymentMethodType,
              confirmedAt: now,
              failedAt: null,
              expiredAt: null,
              canceledAt: null,
              rawProviderPayload: checkoutSession as Prisma.InputJsonValue,
            },
          });
        });

        await this.paymentApplicationService.applyPaidAttempt(attempt.id);

        return this.prisma.billingPaymentAttempt.findUnique({
          where: { id: paymentAttemptId },
          include: {
            subscriptionInvoice: true,
          },
        });
      }
    } catch (error) {
      this.logger.warn(
        `Failed to sync manual payment attempt ${attempt.id} with PayMongo: ${error instanceof Error ? error.message : 'Unknown provider error'}`,
      );
    }

    return attempt;
  }

  /** Saved-card add-on attempts have a payment intent and no checkout session. */
  private async syncPaymentIntentAttempt(attempt: { id: number; externalPaymentIntentId: string | null }) {
    try {
      const intent = await this.paymongoService.retrievePaymentIntent(attempt.externalPaymentIntentId ?? '');
      await this.settlePaymentIntentAttempt(attempt.id, intent);
    } catch (error) {
      this.logger.warn(`Failed to sync payment intent attempt ${attempt.id}: ${error instanceof Error ? error.message : 'Unknown provider error'}`);
    }

    return this.prisma.billingPaymentAttempt.findUnique({ where: { id: attempt.id }, include: { subscriptionInvoice: true } });
  }

  /** Records a PayMongo payment intent result on the attempt and applies it when paid. Returns the intent status. */
  private async settlePaymentIntentAttempt(attemptId: number, intent: unknown) {
    const attributes = readProviderResponseAttributes(readProviderResponseData(intent as Record<string, unknown>));
    const status = readProviderString(attributes.status);

    if (status === 'succeeded') {
      const now = new Date();
      const payment = readFirstProviderArrayObject(attributes.payments);
      const attempt = await this.prisma.billingPaymentAttempt.findUniqueOrThrow({ where: { id: attemptId } });

      await this.prisma.$transaction(async (tx) => {
        await tx.subscriptionInvoice.update({
          where: { id: attempt.subscriptionInvoiceId },
          data: {
            status: SubscriptionInvoiceStatus.PAID,
            amountDueInCents: 0,
            amountPaidInCents: attempt.amountInCents,
            paidAt: now,
            finalizedAt: now,
            rawProviderPayload: intent as Prisma.InputJsonValue,
          },
        });
        await tx.billingPaymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: BillingPaymentAttemptStatus.PAID,
            externalPaymentId: readProviderString(payment?.id),
            paymentMethodType: 'card',
            confirmedAt: now,
            rawProviderPayload: intent as Prisma.InputJsonValue,
          },
        });
      });
      await this.paymentApplicationService.applyPaidAttempt(attempt.id);
    } else if (status === 'awaiting_payment_method') {
      await this.prisma.billingPaymentAttempt.update({
        where: { id: attemptId },
        data: { status: BillingPaymentAttemptStatus.FAILED, failedAt: new Date(), rawProviderPayload: intent as Prisma.InputJsonValue },
      });
    }

    return { status, attributes };
  }

  async getManualPaymentAttempt(user: AuthUser, paymentAttemptId: number) {
    let paymentAttempt = await this.prisma.billingPaymentAttempt.findUnique({
      where: {
        id: paymentAttemptId,
      },
      include: {
        subscriptionInvoice: true,
        companySubscription: {
          include: companySubscriptionDetailsInclude,
        },
      },
    });

    if (!paymentAttempt) {
      throw new NotFoundException('Payment attempt not found.');
    }

    if (paymentAttempt.status !== BillingPaymentAttemptStatus.PAID && (paymentAttempt.externalCheckoutSessionId || paymentAttempt.externalPaymentIntentId)) {
      const syncedAttempt = await this.syncManualPaymentAttemptWithProvider(paymentAttempt.id);
      if (syncedAttempt && syncedAttempt.status === BillingPaymentAttemptStatus.PAID) {
        paymentAttempt =
          (await this.prisma.billingPaymentAttempt.findUnique({
            where: {
              id: paymentAttemptId,
            },
            include: {
              subscriptionInvoice: true,
              companySubscription: {
                include: companySubscriptionDetailsInclude,
              },
            },
          })) ?? paymentAttempt;
      }
    }

    if (paymentAttempt.ownerUserId !== user.id && user.role !== AppRole.SUPER_ADMIN) {
      if (!paymentAttempt.companyId) {
        throw new ForbiddenException('You cannot view this payment attempt.');
      }

      const membership = await this.prisma.membership.findUnique({
        where: {
          userId_companyId: {
            userId: user.id,
            companyId: paymentAttempt.companyId,
          },
        },
        select: {
          role: true,
          status: true,
        },
      });

      if (membership?.role !== MembershipRole.ADMIN || membership.status === MembershipStatus.INVITED) {
        throw new ForbiddenException('This payment attempt is not available to this account.');
      }
    }

    return {
      id: paymentAttempt.id,
      paymentAttemptId: paymentAttempt.id,
      paymentRequestId: paymentAttempt.id,
      purpose: paymentAttempt.purpose,
      status: paymentAttempt.status,
      applicationStatus: paymentAttempt.applicationStatus,
      invoice: this.mapSubscriptionInvoice(paymentAttempt.subscriptionInvoice),
      amountInCents: paymentAttempt.amountInCents,
      currency: paymentAttempt.currency,
      checkoutSessionId: paymentAttempt.externalCheckoutSessionId,
      paidAt: paymentAttempt.confirmedAt,
      confirmedAt: paymentAttempt.confirmedAt,
      failedAt: paymentAttempt.failedAt,
      expiredAt: paymentAttempt.expiredAt,
      canceledAt: paymentAttempt.canceledAt,
      appliedAt: paymentAttempt.appliedAt,
      applicationAttempts: paymentAttempt.applicationAttempts,
      lastApplicationAttemptAt: paymentAttempt.lastApplicationAttemptAt,
      applicationError: paymentAttempt.applicationError,
      subscription: paymentAttempt.companySubscription ? mapCompanySubscription(paymentAttempt.companySubscription) : null,
    };
  }

  /** @deprecated Use getManualPaymentAttempt. */
  async getManualPaymentRequest(user: AuthUser, paymentAttemptId: number) {
    return this.getManualPaymentAttempt(user, paymentAttemptId);
  }

  async retryPaymentAttemptApplication(user: AuthUser, paymentAttemptId: number) {
    if (user.role !== AppRole.SUPER_ADMIN) {
      throw new ForbiddenException('Only super administrators can retry billing payment application.');
    }

    const result = await this.paymentApplicationService.applyPaidAttempt(paymentAttemptId);
    const paymentAttempt = await this.getManualPaymentAttempt(user, paymentAttemptId);

    return {
      ...paymentAttempt,
      retry: result,
    };
  }

  async prepareCompanySubscription(input: {
    companyId: number;
    ownerUserId: number;
    planCode: string;
    billingCycle: BillingCycle;
    billingEmail?: string | null;
  }) {
    const companyId = input.companyId;

    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
    });

    if (!company) {
      throw new NotFoundException('Company not found.');
    }

    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: {
        code: input.planCode.trim().toUpperCase(),
      },
      include: {
        prices: {
          where: { isActive: true },
          orderBy: [{ billingCycle: 'asc' }],
        },
      },
    });

    if (!plan || !plan.isActive) {
      throw new BadRequestException('Selected subscription plan is invalid.');
    }

    const planPrice = plan.prices.find((price) => price.billingCycle === input.billingCycle);

    if (!planPrice) {
      throw new BadRequestException('Selected billing interval is not available for this plan.');
    }

    const latestSubscription = await this.prisma.companySubscription.findFirst({
      where: {
        companyId,
      },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    });

    const blockingStatuses = new Set<SubscriptionStatus>([
      SubscriptionStatus.INCOMPLETE,
      SubscriptionStatus.TRIALING,
      SubscriptionStatus.ACTIVE,
      SubscriptionStatus.PAST_DUE,
      SubscriptionStatus.UNPAID,
    ]);

    if (latestSubscription && blockingStatuses.has(latestSubscription.status)) {
      if (
        latestSubscription.status === SubscriptionStatus.INCOMPLETE &&
        latestSubscription.subscriptionPlanId === plan.id &&
        latestSubscription.billingCycle === input.billingCycle
      ) {
        const existingSubscription = await this.prisma.companySubscription.findUniqueOrThrow({
          where: {
            id: latestSubscription.id,
          },
          include: companySubscriptionDetailsInclude,
        });

        return {
          message: 'Subscription already exists. Attach a payment method and wait for webhook confirmation before granting paid access.',
          subscription: mapCompanySubscription(existingSubscription),
          paymentSetup: {
            latestInvoiceId: existingSubscription.latestInvoiceExternalId,
            latestPaymentIntentId: existingSubscription.latestPaymentIntentId,
          },
        };
      }

      throw new BadRequestException('This company already has an in-flight or active subscription. Cancel or settle it first.');
    }

    const fallbackEmail = await this.getCompanyAdminEmail(input.ownerUserId);
    const customerInput = {
      companyId,
      ownerUserId: input.ownerUserId,
      companyName: company.legalName?.trim() || company.name,
      ownerFirstName: company.ownerFirstName,
      ownerLastName: company.ownerLastName,
      contactNumber: company.contactNumber,
      preferredEmail: input.billingEmail ?? null,
      fallbackEmail,
    };

    const billingCustomer = await this.ensureBillingCustomer(customerInput);

    const externalPlanId = await this.ensureExternalPlanId(plan, planPrice, input.billingCycle);

    const remoteSubscription = await this.paymongoService.createSubscription({
      customerId: billingCustomer.externalCustomerId,
      planId: externalPlanId,
      metadata: {
        company_id: companyId,
        local_plan_code: plan.code,
        local_plan_price_id: planPrice.id,
        local_billing_cycle: input.billingCycle,
      },
    });

    const remoteSubscriptionData = readProviderResponseData(remoteSubscription);
    const remoteSubscriptionAttributes = readProviderResponseAttributes(remoteSubscriptionData);
    const latestInvoice = readProviderObject(remoteSubscriptionAttributes.latest_invoice);
    const latestInvoiceAttributes = readProviderObject(latestInvoice?.attributes);
    const latestPaymentIntent = readProviderObject(latestInvoice?.payment_intent);

    const createdSubscription = await this.prisma.$transaction(async (tx) => {
      const subscription = await tx.companySubscription.create({
        data: {
          companyId,
          subscriptionPlanId: plan.id,
          subscriptionPlanPriceId: planPrice.id,
          billingCustomerId: billingCustomer.id,
          billingCycle: input.billingCycle,
          billingMode: BillingMode.AUTO,
          autoRenew: true,
          billingProvider: BillingProvider.PAYMONGO,
          status: mapProviderSubscriptionStatus(readProviderString(remoteSubscriptionAttributes.status) ?? 'incomplete'),
          externalCustomerId: billingCustomer.externalCustomerId,
          externalSubscriptionId: readProviderString(remoteSubscriptionData.id),
          externalPlanId,
          latestInvoiceExternalId: readProviderString(latestInvoice?.id),
          latestPaymentIntentId: readProviderString(latestPaymentIntent?.id),
          startsAt: readProviderUnixDate(remoteSubscriptionAttributes.created_at) ?? new Date(),
          trialEndsAt:
            plan.trialDays > 0
              ? (readProviderUnixDate(remoteSubscriptionAttributes.trial_end) ??
                readProviderUnixDate(remoteSubscriptionAttributes.next_billing_schedule) ??
                this.addBillingInterval(readProviderUnixDate(remoteSubscriptionAttributes.created_at) ?? new Date(), {
                  intervalCount: plan.trialDays,
                  intervalUnit: 'DAY',
                }))
              : null,
          currentPeriodStartAt: readProviderUnixDate(remoteSubscriptionAttributes.created_at) ?? null,
          nextBillingAt: readProviderUnixDate(remoteSubscriptionAttributes.next_billing_schedule),
          rawProviderPayload: remoteSubscription as Prisma.InputJsonValue,
        },
      });

      const latestInvoiceId = readProviderString(latestInvoice?.id);

      if (latestInvoiceId) {
        await tx.subscriptionInvoice.upsert({
          where: {
            externalInvoiceId: latestInvoiceId,
          },
          update: {
            externalPaymentIntentId: readProviderString(latestPaymentIntent?.id),
            status: this.normalizeSubscriptionInvoiceStatus(readProviderString(latestInvoiceAttributes?.status)),
            billingReason: readProviderString(latestInvoiceAttributes?.billing_reason) ?? 'subscription_create',
            currency: plan.currency,
            amountDueInCents: readProviderNumber(latestInvoiceAttributes?.amount_due),
            amountPaidInCents: readProviderNumber(latestInvoiceAttributes?.amount_paid),
            dueAt: readProviderUnixDate(latestInvoiceAttributes?.due_at),
            paidAt: readProviderUnixDate(latestInvoiceAttributes?.paid_at),
            finalizedAt: readProviderUnixDate(latestInvoiceAttributes?.finalized_at),
            rawProviderPayload: remoteSubscription as Prisma.InputJsonValue,
          },
          create: {
            companySubscriptionId: subscription.id,
            billingProvider: BillingProvider.PAYMONGO,
            externalInvoiceId: latestInvoiceId,
            externalPaymentIntentId: readProviderString(latestPaymentIntent?.id),
            status: this.normalizeSubscriptionInvoiceStatus(readProviderString(latestInvoiceAttributes?.status)),
            billingReason: readProviderString(latestInvoiceAttributes?.billing_reason) ?? 'subscription_create',
            currency: plan.currency,
            amountDueInCents: readProviderNumber(latestInvoiceAttributes?.amount_due),
            amountPaidInCents: readProviderNumber(latestInvoiceAttributes?.amount_paid),
            dueAt: readProviderUnixDate(latestInvoiceAttributes?.due_at),
            paidAt: readProviderUnixDate(latestInvoiceAttributes?.paid_at),
            finalizedAt: readProviderUnixDate(latestInvoiceAttributes?.finalized_at),
            rawProviderPayload: remoteSubscription as Prisma.InputJsonValue,
          },
        });
      }

      return tx.companySubscription.findUniqueOrThrow({
        where: { id: subscription.id },
        include: companySubscriptionDetailsInclude,
      });
    });

    this.logger.log(`Created PayMongo subscription ${createdSubscription.externalSubscriptionId ?? 'unknown'} for company ${companyId}.`);

    return {
      message: 'Subscription created. Attach a payment method and wait for webhook confirmation before granting paid access.',
      subscription: mapCompanySubscription(createdSubscription),
      paymentSetup: {
        latestInvoiceId: createdSubscription.latestInvoiceExternalId,
        latestPaymentIntentId: createdSubscription.latestPaymentIntentId,
      },
    };
  }

  private isAddOnPurpose(purpose: BillingPaymentPurpose): purpose is AddOnPurpose {
    return (AddOnPurposes as readonly BillingPaymentPurpose[]).includes(purpose);
  }

  async getAddOnQuote(user: AuthUser, dto: AddOnQuoteDto) {
    await this.assertCanManageCompanyBilling(user, dto.companyId);
    const { subscription, quote, payment } = await this.resolveAddOnQuote(dto.companyId, dto.purpose);

    return {
      billingMode: payment.billingMode,
      paymentMethod: payment.paymentMethod,
      requiresPayment: quote.requiresPayment,
      noChargeReason: quote.requiresPayment ? null : subscription ? ('NO_ADD_ON_PRICE' as const) : ('NO_ACTIVE_SUBSCRIPTION' as const),
      unusedPaymentAttemptId: quote.requiresPayment ? await this.findUnusedAddOnPayment(user.id, dto.companyId, dto.purpose) : null,
      amountInCents: quote.amountInCents,
      fullCycleAmountInCents: quote.fullCycleAmountInCents,
      currency: quote.currency,
      billingCycle: quote.billingCycle,
      periodStartAt: quote.periodStart?.toISOString() ?? null,
      periodEndAt: quote.periodEnd?.toISOString() ?? null,
      daysRemaining: quote.daysRemaining,
      daysInPeriod: quote.daysInPeriod,
    };
  }

  /** Newest PAID add-on attempt of this user that was never used to create anything (the save failed after paying). */
  private async findUnusedAddOnPayment(userId: number, companyId: number, purpose: AddOnPurpose) {
    const attempts = await this.prisma.billingPaymentAttempt.findMany({
      where: {
        ownerUserId: userId,
        companyId,
        purpose,
        status: BillingPaymentAttemptStatus.PAID,
        applicationStatus: { not: BillingApplicationStatus.FAILED },
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 5,
      select: { id: true, metadata: true },
    });
    const unused = attempts.find((attempt) => {
      const metadata = attempt.metadata;

      return !!metadata && typeof metadata === 'object' && !Array.isArray(metadata) && 'addon_purpose' in metadata && !('addon_consumed_at' in metadata);
    });

    return unused?.id ?? null;
  }

  /**
   * Prorated charge for adding one user/branch to `companyId`. Callers must authorize the user first.
   * Only ACTIVE/TRIALING subscriptions are charged; other states keep their existing validation.
   */
  async resolveAddOnQuote(companyId: number, purpose: AddOnPurpose, now = new Date()) {
    // Satellites share the Branch add-on (one status and price for both).
    const metric = purpose === BillingPaymentPurpose.ADDITIONAL_USER ? SubscriptionUsageMetric.USER : SubscriptionUsageMetric.BRANCH;
    const usageAddOns = await this.loadUsageAddOns();

    if (!isUsageAddOnPurchasable(metric, usageAddOns)) {
      throw new ForbiddenException({
        statusCode: HttpStatus.FORBIDDEN,
        code: 'ADDON_UNAVAILABLE',
        message: `Additional ${metric === SubscriptionUsageMetric.USER ? 'users' : 'branches and satellites'} are not available for purchase right now.`,
      });
    }

    const subscription = await this.prisma.companySubscription.findFirst({
      where: { companyId },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
      include: {
        plan: {
          include: {
            prices: { where: { isActive: true } },
            usageRules: { where: { isActive: true } },
            discountTiers: { where: { isActive: true } },
          },
        },
      },
    });
    const none = { requiresPayment: false, amountInCents: 0, fullCycleAmountInCents: 0, daysRemaining: 0, daysInPeriod: 0 };
    const savedCard =
      subscription?.billingMode === BillingMode.AUTO && subscription.externalPaymentMethodId
        ? await this.prisma.billingPaymentMethod.findUnique({
            where: { externalPaymentMethodId: subscription.externalPaymentMethodId },
            select: { brand: true, last4: true },
          })
        : null;
    // Auto billing without a stored card falls back to checkout like MANUAL.
    const payment = {
      billingMode: savedCard ? BillingMode.AUTO : BillingMode.MANUAL,
      paymentMethod: savedCard ? { brand: savedCard.brand, last4: savedCard.last4 } : null,
    };
    const periodEnd = subscription?.nextBillingAt ?? subscription?.endsAt ?? null;

    if (!subscription || !periodEnd || (subscription.status !== SubscriptionStatus.ACTIVE && subscription.status !== SubscriptionStatus.TRIALING)) {
      return {
        subscription: null,
        payment,
        quote: {
          ...none,
          currency: subscription?.plan.currency ?? 'PHP',
          billingCycle: subscription?.billingCycle ?? null,
          periodStart: null,
          periodEnd: null,
        },
      };
    }

    const usage = await this.countBillableUsage(companyId);
    const currentCount = metric === SubscriptionUsageMetric.USER ? usage.users : usage.branches;
    let periodStart = subscription.currentPeriodStartAt ?? subscription.startsAt;

    if (periodStart.getTime() >= periodEnd.getTime()) {
      periodStart = new Date(periodEnd);
      periodStart.setMonth(periodStart.getMonth() - getBillingCycleMonthMultiplier(subscription.billingCycle));
    }

    const charge = calculateProratedAddOnCharge({
      metric,
      currentCount,
      billingCycle: subscription.billingCycle,
      usageRules: subscription.plan.usageRules,
      discountTiers: subscription.plan.discountTiers,
      usageAddOns,
      periodStart,
      periodEnd,
      now,
    });

    return {
      subscription,
      payment,
      quote: { ...charge, currency: subscription.plan.currency, billingCycle: subscription.billingCycle, periodStart, periodEnd },
    };
  }

  private async resolveAddOnCheckoutContext(user: AuthUser, purpose: AddOnPurpose, companyId?: number) {
    if (!companyId) {
      throw new BadRequestException('companyId is required for add-on checkout.');
    }

    await this.assertCanManageCompanyBilling(user, companyId);
    const company = await this.prisma.company.findUnique({ where: { id: companyId } });

    if (!company) {
      throw new NotFoundException('Company not found.');
    }

    const { subscription, quote } = await this.resolveAddOnQuote(companyId, purpose);

    if (!subscription || !quote.requiresPayment || !quote.periodEnd || !quote.billingCycle) {
      throw new BadRequestException('No payment is required to add this item.');
    }

    const planPrice = subscription.plan.prices.find((price) => price.billingCycle === subscription.billingCycle);

    if (!planPrice) {
      throw new BadRequestException('The company subscription has no price for its billing cycle.');
    }

    return {
      company,
      plan: subscription.plan,
      planPrice,
      subscription,
      billingCycle: subscription.billingCycle,
      quote: { ...quote, periodEnd: quote.periodEnd },
    };
  }

  /**
   * Charges the company's saved card for an add-on (AUTO billing). Falls through to FAILED so the
   * caller can offer the normal checkout instead.
   */
  async chargeAddOnWithSavedCard(user: AuthUser, dto: AddOnChargeDto): Promise<AddOnChargeResponseDto> {
    const addOn = await this.resolveAddOnCheckoutContext(user, dto.purpose, dto.companyId);
    const { company, plan, planPrice, subscription, billingCycle, quote } = addOn;
    const paymentMethodId = subscription.billingMode === BillingMode.AUTO ? subscription.externalPaymentMethodId : null;

    if (!paymentMethodId) {
      throw new BadRequestException('This company has no saved card; use checkout instead.');
    }

    const periodStart = new Date();
    const description = this.describeAddOnCharge(dto.purpose, periodStart, quote.periodEnd);
    // shortcut: the invoice/attempt rows are tagged MANUAL like checkout add-ons; add a CARD mode if reporting needs to tell them apart.
    const invoice = await this.ensureManualSubscriptionInvoice({
      companyId: company.id,
      ownerUserId: user.id,
      companySubscriptionId: subscription.id,
      subscriptionPlanId: plan.id,
      subscriptionPlanPriceId: planPrice.id,
      purpose: dto.purpose,
      billingCycle,
      planCode: plan.code,
      planName: plan.name,
      description,
      amountInCents: quote.amountInCents,
      currency: plan.currency,
      periodStart,
      periodEnd: quote.periodEnd,
    });
    const attempt = await this.createManualPaymentAttempt({
      invoiceId: invoice.id,
      companyId: company.id,
      ownerUserId: user.id,
      companySubscriptionId: subscription.id,
      subscriptionPlanId: plan.id,
      subscriptionPlanPriceId: planPrice.id,
      purpose: dto.purpose,
      amountInCents: quote.amountInCents,
      currency: invoice.currency,
      successUrl: dto.returnUrl,
      cancelUrl: dto.returnUrl,
      billingCycle,
      planCode: plan.code,
    });
    const metadata = {
      payment_purpose: dto.purpose,
      company_id: company.id,
      owner_user_id: user.id,
      local_payment_attempt_id: attempt.id,
      local_invoice_id: invoice.id,
      addon_purpose: dto.purpose,
      proration_period_start: periodStart.toISOString(),
      proration_period_end: quote.periodEnd.toISOString(),
    };
    const fail = async (message: string) => {
      await this.prisma.billingPaymentAttempt.update({
        where: { id: attempt.id },
        data: { status: BillingPaymentAttemptStatus.FAILED, failedAt: new Date(), applicationError: message },
      });

      return { status: 'FAILED' as const, paymentAttemptId: attempt.id, message };
    };

    try {
      const intent = await this.paymongoService.createPaymentIntent({
        amountInCents: attempt.amountInCents,
        currency: attempt.currency,
        description,
        metadata,
      });
      const intentId = readProviderString(readProviderResponseData(intent).id);

      if (!intentId) {
        return fail('PayMongo did not return a payment intent.');
      }

      await this.prisma.billingPaymentAttempt.update({
        where: { id: attempt.id },
        data: { externalPaymentIntentId: intentId, status: BillingPaymentAttemptStatus.AWAITING_PAYMENT, metadata: { ...metadata, billing_mode: 'CARD' } },
      });
      const returnUrl = this.withQueryParams(dto.returnUrl, {
        paymentAttemptId: String(attempt.id),
        paymentRequestId: String(attempt.id),
        status: 'success',
      });
      const attached = await this.paymongoService.attachPaymentIntent(intentId, paymentMethodId, returnUrl);
      const { status, attributes } = await this.settlePaymentIntentAttempt(attempt.id, attached);

      if (status === 'succeeded') {
        return { status: 'PAID', paymentAttemptId: attempt.id };
      }

      const redirectUrl = readProviderString(readProviderObject(readProviderObject(attributes.next_action)?.redirect)?.url);

      if (status === 'awaiting_next_action' && redirectUrl) {
        return { status: 'REDIRECT', paymentAttemptId: attempt.id, redirectUrl };
      }

      return fail('The saved card could not be charged.');
    } catch (error) {
      this.logger.warn(`Saved-card add-on charge failed for attempt ${attempt.id}: ${error instanceof Error ? error.message : 'Unknown provider error'}`);

      return fail('The saved card could not be charged.');
    }
  }

  private describeAddOnCharge(purpose: BillingPaymentPurpose, from: Date, to: Date) {
    const format = (date: Date) => date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });

    return `${this.describeAddOn(purpose)} (prorated ${format(from)} – ${format(to)})`;
  }

  private describeAddOn(purpose: BillingPaymentPurpose) {
    return purpose === BillingPaymentPurpose.ADDITIONAL_USER
      ? 'Additional user'
      : purpose === BillingPaymentPurpose.ADDITIONAL_SATELLITE
        ? 'Additional satellite'
        : 'Additional branch';
  }

  /**
   * Returns the paid attempt id to consume, or null when adding this item costs nothing.
   * Throws 402 when a charge is due and no valid, unused attempt was supplied.
   */
  async requireAddOnPayment(user: AuthUser, input: { companyId: number; purpose: AddOnPurpose; paymentAttemptId?: number }) {
    const { quote } = await this.resolveAddOnQuote(input.companyId, input.purpose);

    if (!quote.requiresPayment) {
      return null;
    }

    if (!input.paymentAttemptId) {
      throw new HttpException(
        {
          statusCode: HttpStatus.PAYMENT_REQUIRED,
          code: 'ADDON_PAYMENT_REQUIRED',
          message: 'Payment is required before adding this item.',
          companyId: input.companyId,
          amountInCents: quote.amountInCents,
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    const select = { ownerUserId: true, companyId: true, purpose: true, status: true, applicationStatus: true, metadata: true } as const;
    let attempt = await this.prisma.billingPaymentAttempt.findUnique({ where: { id: input.paymentAttemptId }, select });

    if (attempt && attempt.status !== BillingPaymentAttemptStatus.PAID) {
      await this.syncManualPaymentAttemptWithProvider(input.paymentAttemptId);
      attempt = await this.prisma.billingPaymentAttempt.findUnique({ where: { id: input.paymentAttemptId }, select });
    }

    const metadata = attempt?.metadata && typeof attempt.metadata === 'object' && !Array.isArray(attempt.metadata) ? attempt.metadata : null;

    if (
      !attempt ||
      attempt.ownerUserId !== user.id ||
      attempt.companyId !== input.companyId ||
      attempt.purpose !== input.purpose ||
      attempt.status !== BillingPaymentAttemptStatus.PAID ||
      attempt.applicationStatus === BillingApplicationStatus.FAILED
    ) {
      throw new BadRequestException('A confirmed payment for this company is required before adding this item.');
    }

    if (metadata && 'addon_consumed_at' in metadata) {
      throw new ConflictException('This payment has already been used.');
    }

    return input.paymentAttemptId;
  }

  /** Atomically marks a paid add-on attempt as used. Run inside the same transaction that creates the user/branch. */
  async claimAddOnPaymentAttempt(tx: Prisma.TransactionClient, paymentAttemptId: number) {
    const claimed = await tx.$executeRaw`
      UPDATE billing_payment_attempts
      SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('addon_consumed_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
      WHERE id = ${paymentAttemptId} AND (metadata ->> 'addon_consumed_at') IS NULL`;

    if (claimed !== 1) {
      throw new ConflictException('This payment has already been used.');
    }
  }

  /**
   * Records an add-on that cost nothing as a PAID zero-amount invoice, so purchase history lists free and paid add-ons.
   * Run inside the transaction that creates the user/branch.
   */
  async recordFreeAddOn(tx: Prisma.TransactionClient, input: { companyId: number; ownerUserId: number; purpose: AddOnPurpose; itemName: string }) {
    const subscription = await tx.companySubscription.findFirst({
      where: { companyId: input.companyId },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, subscriptionPlanId: true, billingCycle: true, plan: { select: { code: true, name: true, currency: true } } },
    });

    // shortcut: invoices are listed through a subscription, so a company that never had one gets no record; give invoices a company relation if that case matters.
    if (!subscription) {
      return;
    }

    const now = new Date();
    const invoice = await tx.subscriptionInvoice.create({
      data: {
        companyId: input.companyId,
        ownerUserId: input.ownerUserId,
        companySubscriptionId: subscription.id,
        subscriptionPlanId: subscription.subscriptionPlanId,
        status: SubscriptionInvoiceStatus.PAID,
        purpose: input.purpose,
        billingReason: input.purpose.toLowerCase(),
        planCode: subscription.plan.code,
        planName: subscription.plan.name,
        billingCycle: subscription.billingCycle,
        description: `${this.describeAddOn(input.purpose)}: ${input.itemName} (no charge)`,
        unitAmountInCents: 0,
        subtotalInCents: 0,
        totalAmountInCents: 0,
        amountDueInCents: 0,
        amountPaidInCents: 0,
        currency: subscription.plan.currency,
        issuedAt: now,
        paidAt: now,
        periodStartAt: now,
        periodEndAt: now,
      },
    });
    await tx.subscriptionInvoice.update({ where: { id: invoice.id }, data: { invoiceNumber: `GBN-INV-${invoice.id}` } });
  }

  /** Emails the owner (and the paying admin) once paid add-ons are used. Runs after commit, so failures are only logged. */
  async notifyAddOnPurchased(actorUserId: number, paymentAttemptIds: number[]) {
    if (paymentAttemptIds.length === 0) {
      return;
    }

    try {
      const person = { select: { id: true, name: true, email: true } } as const;
      const [actor, attempts] = await Promise.all([
        this.prisma.user.findUnique({ where: { id: actorUserId }, ...person }),
        this.prisma.billingPaymentAttempt.findMany({
          where: { id: { in: paymentAttemptIds } },
          select: {
            amountInCents: true,
            currency: true,
            subscriptionInvoice: { select: { id: true, invoiceNumber: true, description: true } },
            company: { select: { id: true, name: true, createdByUser: person } },
          },
        }),
      ]);
      const frontendUrl = this.configService.get<string>('FRONTEND_URL') ?? '';

      for (const { amountInCents, currency, subscriptionInvoice: invoice, company } of attempts) {
        for (const recipient of resolveOwnerRecipients({ owner: company.createdByUser, actor })) {
          void this.authMailService
            .sendAddOnPurchased(recipient.email, {
              recipientName: recipient.name,
              companyName: company.name,
              description: invoice.description ?? 'Add-on',
              addedByName: actor?.name ?? 'An admin',
              amountInCents,
              currency,
              invoiceNo: invoice.invoiceNumber ?? `GBN-INV-${invoice.id}`,
              billingUrl: `${frontendUrl.replace(/\/+$/, '')}/workspace/billing-and-subscription/${company.id}`,
            })
            .catch((error: unknown) =>
              this.logger.warn(`Unable to queue add-on purchased email for user ${recipient.id}: ${error instanceof Error ? error.message : 'Unknown error'}`),
            );
        }
      }
    } catch (error) {
      this.logger.warn(
        `Unable to notify the owner of add-on payments ${paymentAttemptIds.join(', ')}: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  private async calculateRenewalAddOnsInCents(input: { companyId: number; subscriptionId: number; planId: number; billingCycle: BillingCycle }) {
    const usageAddOns = await this.loadUsageAddOns();
    const [plan, usage, grants] = await Promise.all([
      this.prisma.subscriptionPlan.findUnique({
        where: { id: input.planId },
        select: { usageRules: { where: { isActive: true } }, discountTiers: { where: { isActive: true } } },
      }),
      this.countBillableUsage(input.companyId, { forRenewal: true }),
      this.prisma.companySubscriptionAddOn.findMany({
        where: { companySubscriptionId: input.subscriptionId, status: CompanySubscriptionAddOnStatus.ACTIVE, cancelAtPeriodEnd: false },
        include: { addOn: { include: { prices: { where: { isActive: true } } } } },
      }),
    ]);
    const pricing = { billingCycle: input.billingCycle, usageRules: plan?.usageRules ?? [], discountTiers: plan?.discountTiers ?? [], usageAddOns };
    const usageTotal =
      calculateMetricAddOnQuote({ ...pricing, metric: SubscriptionUsageMetric.BRANCH, actualCount: usage.branches }).billingAmountInCents +
      calculateMetricAddOnQuote({ ...pricing, metric: SubscriptionUsageMetric.USER, actualCount: usage.users }).billingAmountInCents;

    return usageTotal + calculateModuleAddOns(grants, input.billingCycle).reduce((sum, item) => sum + item.billingAmountInCents, 0);
  }

  /**
   * AUTO billing: PayMongo bills only the plan amount, so after a paid PayMongo renewal invoice the
   * company's usage extras and module add-ons are charged to the saved card as a separate RENEWAL_ADDON
   * invoice. One charge per renewal period; a failed or 3-D Secure charge leaves the invoice OPEN.
   */
  async chargeRenewalAddOns(companySubscriptionId: number, renewal: { periodStartAt: Date | null; periodEndAt: Date | null }) {
    const subscription = await this.prisma.companySubscription.findUnique({
      where: { id: companySubscriptionId },
      include: { company: { select: { id: true, createdByUserId: true } }, plan: { include: { prices: { where: { isActive: true } } } } },
    });
    const paymentMethodId = subscription?.billingMode === BillingMode.AUTO ? subscription.externalPaymentMethodId : null;
    const planPrice = subscription?.plan.prices.find((price) => price.billingCycle === subscription.billingCycle);

    if (!subscription || !paymentMethodId || !planPrice) {
      return { status: 'SKIPPED' as const };
    }

    const periodStart = renewal.periodStartAt ?? new Date();
    const alreadyBilled = await this.prisma.subscriptionInvoice.findFirst({
      where: { companySubscriptionId, purpose: BillingPaymentPurpose.RENEWAL_ADDON, periodStartAt: periodStart },
      select: { id: true },
    });

    if (alreadyBilled) {
      return { status: 'SKIPPED' as const };
    }

    const amountInCents = await this.calculateRenewalAddOnsInCents({
      companyId: subscription.companyId,
      subscriptionId: subscription.id,
      planId: subscription.subscriptionPlanId,
      billingCycle: subscription.billingCycle,
    });

    if (amountInCents <= 0) {
      return { status: 'SKIPPED' as const };
    }

    const ownerUserId = subscription.company.createdByUserId;
    const description = `${subscription.plan.name} ${this.getBillingCycleLabel(subscription.billingCycle)} add-ons`;
    const invoice = await this.ensureManualSubscriptionInvoice({
      companyId: subscription.companyId,
      ownerUserId,
      companySubscriptionId: subscription.id,
      subscriptionPlanId: subscription.plan.id,
      subscriptionPlanPriceId: planPrice.id,
      purpose: BillingPaymentPurpose.RENEWAL_ADDON,
      billingCycle: subscription.billingCycle,
      planCode: subscription.plan.code,
      planName: subscription.plan.name,
      description,
      amountInCents,
      currency: subscription.plan.currency,
      periodStart,
      periodEnd: renewal.periodEndAt ?? subscription.nextBillingAt ?? periodStart,
      reuseOpenInvoice: false,
    });
    const frontendUrl = this.configService.get<string>('FRONTEND_URL') ?? '';
    const attempt = await this.createManualPaymentAttempt({
      invoiceId: invoice.id,
      companyId: subscription.companyId,
      ownerUserId,
      companySubscriptionId: subscription.id,
      subscriptionPlanId: subscription.plan.id,
      subscriptionPlanPriceId: planPrice.id,
      purpose: BillingPaymentPurpose.RENEWAL_ADDON,
      amountInCents,
      currency: invoice.currency,
      successUrl: frontendUrl,
      cancelUrl: frontendUrl,
      billingCycle: subscription.billingCycle,
      planCode: subscription.plan.code,
    });
    const fail = async (message: string) => {
      await this.prisma.billingPaymentAttempt.update({
        where: { id: attempt.id },
        data: { status: BillingPaymentAttemptStatus.FAILED, failedAt: new Date(), applicationError: message },
      });
      this.logger.warn(`Renewal add-on charge ${attempt.id} for company ${subscription.companyId} not collected: ${message}`);

      return { status: 'FAILED' as const, paymentAttemptId: attempt.id };
    };

    try {
      const intent = await this.paymongoService.createPaymentIntent({
        amountInCents,
        currency: invoice.currency,
        description,
        metadata: {
          payment_purpose: BillingPaymentPurpose.RENEWAL_ADDON,
          company_id: subscription.companyId,
          local_payment_attempt_id: attempt.id,
          local_invoice_id: invoice.id,
        },
      });
      const intentId = readProviderString(readProviderResponseData(intent).id);

      if (!intentId) {
        return fail('PayMongo did not return a payment intent.');
      }

      await this.prisma.billingPaymentAttempt.update({
        where: { id: attempt.id },
        data: { externalPaymentIntentId: intentId, status: BillingPaymentAttemptStatus.AWAITING_PAYMENT },
      });
      // Off-session: no return URL, so a card that needs 3-D Secure fails here and the invoice stays OPEN.
      const attached = await this.paymongoService.attachPaymentIntent(intentId, paymentMethodId);
      const { status } = await this.settlePaymentIntentAttempt(attempt.id, attached);

      return status === 'succeeded' ? { status: 'PAID' as const, paymentAttemptId: attempt.id } : fail('The saved card could not be charged.');
    } catch (error) {
      return fail(error instanceof Error ? error.message : 'Unknown provider error');
    }
  }

  /** Built-in Branch/Satellite/User add-ons maintained in Super Admin Add-Ons. */
  loadUsageAddOns() {
    return this.prisma.addOn.findMany(UsageAddOnPriceQuery);
  }

  /**
   * Billable unit counts; satellites count as branches (they share the Branch add-on).
   * forRenewal leaves out items scheduled to end with the current period; purchase proration still counts them.
   */
  private async countBillableUsage(companyId: number, options: { forRenewal?: boolean } = {}) {
    const renewalOnly = options.forRenewal ? { cancelAtPeriodEnd: false } : {};
    // The company owner's seat is never billed.
    const company = await this.prisma.company.findUnique({ where: { id: companyId }, select: { createdByUserId: true } });
    const notOwner = company?.createdByUserId ? { userId: { not: company.createdByUserId } } : {};
    const [branches, users] = await Promise.all([
      this.prisma.companyUnit.count({
        where: { companyId, isActive: true, type: { in: [CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] }, ...renewalOnly },
      }),
      this.prisma.membership.count({ where: { companyId, status: { not: MembershipStatus.REMOVED }, ...notOwner, ...renewalOnly } }),
    ]);

    return { branches, users };
  }

  /** Whether new branches/satellites and users can be purchased (their usage add-on is ACTIVE). */
  async getUsageAddOnAvailability() {
    const usageAddOns = await this.loadUsageAddOns();

    return {
      branch: isUsageAddOnPurchasable(SubscriptionUsageMetric.BRANCH, usageAddOns),
      user: isUsageAddOnPurchasable(SubscriptionUsageMetric.USER, usageAddOns),
    };
  }

  private async resolveOpenRenewalAddOnCheckoutContext(user: AuthUser, companyId?: number | null) {
    if (!companyId) {
      throw new BadRequestException('companyId is required to pay add-ons.');
    }

    await this.assertCanManageCompanyBilling(user, companyId);
    const invoice = await this.prisma.subscriptionInvoice.findFirst({
      where: { companyId, purpose: BillingPaymentPurpose.RENEWAL_ADDON, status: SubscriptionInvoiceStatus.OPEN },
      orderBy: [{ createdAt: 'desc' }],
    });
    const [company, plan, planPrice] = invoice
      ? await Promise.all([
          this.prisma.company.findUnique({ where: { id: companyId } }),
          invoice.subscriptionPlanId ? this.prisma.subscriptionPlan.findUnique({ where: { id: invoice.subscriptionPlanId } }) : null,
          invoice.subscriptionPlanPriceId ? this.prisma.subscriptionPlanPrice.findUnique({ where: { id: invoice.subscriptionPlanPriceId } }) : null,
        ])
      : [null, null, null];

    if (!invoice || !company || !plan || !planPrice || !invoice.companySubscriptionId || !invoice.billingCycle) {
      throw new BadRequestException('There are no unpaid add-on charges for this company.');
    }

    return { company, plan, planPrice, subscription: { id: invoice.companySubscriptionId }, billingCycle: invoice.billingCycle, invoice };
  }

  private async resolveManualCheckoutContext(user: AuthUser, dto: CreateManualCheckoutSessionDto) {
    if (!dto.planCode || !dto.billingCycle) {
      throw new BadRequestException('planCode and billingCycle are required for this checkout.');
    }

    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: {
        code: dto.planCode.trim().toUpperCase(),
      },
      include: {
        prices: {
          where: { isActive: true },
          orderBy: [{ billingCycle: 'asc' }],
        },
      },
    });

    if (!plan || !plan.isActive || plan.status !== 'ACTIVE') {
      throw new BadRequestException('Selected subscription plan is invalid.');
    }

    this.assertManualPurposeMatchesPlanScope(dto.purpose, plan.scope);
    const planPrice = plan.prices.find((price) => price.billingCycle === dto.billingCycle);

    if (!planPrice) {
      throw new BadRequestException('Selected billing interval is not available for this plan.');
    }

    const companyId =
      dto.purpose === BillingPaymentPurpose.ONBOARDING
        ? await this.resolveOnboardingManualCompanyId(user.id, plan.id, dto)
        : (dto.companyId ?? this.getCompanyId(user));
    const company = await this.prisma.company.findUnique({
      where: {
        id: companyId,
      },
    });

    if (!company) {
      throw new NotFoundException('Company not found.');
    }

    if (dto.purpose !== BillingPaymentPurpose.ONBOARDING) {
      await this.assertCanManageCompanyBilling(user, company.id);
    }

    return {
      company,
      plan,
      planPrice,
    };
  }

  private assertManualPurposeMatchesPlanScope(purpose: BillingPaymentPurpose, scope: SubscriptionPlanScope) {
    if (scope === SubscriptionPlanScope.ALL) {
      return;
    }

    if (purpose === BillingPaymentPurpose.ONBOARDING && scope !== SubscriptionPlanScope.ONBOARDING) {
      throw new BadRequestException('Selected plan is not available for onboarding.');
    }

    if (purpose === BillingPaymentPurpose.ADDITIONAL_COMPANY && scope !== SubscriptionPlanScope.ADDITIONAL_COMPANY) {
      throw new BadRequestException('Selected plan is not available for additional companies.');
    }
  }

  private async resolveOnboardingManualCompanyId(userId: number, planId: number, dto: CreateManualCheckoutSessionDto) {
    const draft = await this.prisma.userOnboardingDraft.findUnique({
      where: {
        userId,
      },
      select: {
        billingCycle: true,
        provisionedCompanyId: true,
        subscriptionPlanId: true,
      },
    });

    if (!draft?.provisionedCompanyId) {
      throw new BadRequestException('Complete company details before starting manual checkout.');
    }

    if (draft.subscriptionPlanId !== planId || draft.billingCycle !== dto.billingCycle) {
      throw new BadRequestException('Manual checkout must match the selected onboarding plan.');
    }

    return draft.provisionedCompanyId;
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

    if (membership?.role !== MembershipRole.ADMIN || membership.status === MembershipStatus.INVITED) {
      throw new ForbiddenException('Only company admins can manage billing.');
    }
  }

  private async ensureManualCompanySubscription(input: {
    companyId: number;
    ownerUserId: number;
    planId: number;
    planPriceId: number;
    billingCycle: BillingCycle;
  }) {
    const reusableStatuses = [
      SubscriptionStatus.INCOMPLETE,
      SubscriptionStatus.TRIALING,
      SubscriptionStatus.ACTIVE,
      SubscriptionStatus.PAST_DUE,
      SubscriptionStatus.UNPAID,
      SubscriptionStatus.EXPIRED,
    ];
    const existingSubscription = await this.prisma.companySubscription.findFirst({
      where: {
        companyId: input.companyId,
        status: {
          in: reusableStatuses,
        },
      },
      include: companySubscriptionDetailsInclude,
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    });

    if (existingSubscription) {
      return existingSubscription;
    }

    return this.prisma.companySubscription.create({
      data: {
        companyId: input.companyId,
        subscriptionPlanId: input.planId,
        subscriptionPlanPriceId: input.planPriceId,
        billingCycle: input.billingCycle,
        billingMode: BillingMode.MANUAL,
        autoRenew: false,
        billingProvider: BillingProvider.PAYMONGO,
        status: SubscriptionStatus.INCOMPLETE,
        startsAt: new Date(),
        rawProviderPayload: {
          billingMode: BillingMode.MANUAL,
          createdBy: 'manual_checkout_session',
          ownerUserId: input.ownerUserId,
        },
      },
      include: companySubscriptionDetailsInclude,
    });
  }

  private async ensureManualSubscriptionInvoice(input: {
    companyId: number;
    ownerUserId: number | null;
    companySubscriptionId: number | null;
    subscriptionPlanId: number;
    subscriptionPlanPriceId: number;
    purpose: BillingPaymentPurpose;
    billingCycle: BillingCycle;
    planCode: string;
    planName: string;
    description: string;
    amountInCents: number;
    currency: string;
    periodStart: Date;
    periodEnd: Date;
    /** Renewal add-on invoices belong to one period each, so an earlier unpaid one is never reused. */
    reuseOpenInvoice?: boolean;
  }) {
    const existingInvoice =
      input.reuseOpenInvoice === false
        ? null
        : await this.prisma.subscriptionInvoice.findFirst({
            where: {
              companyId: input.companyId,
              ownerUserId: input.ownerUserId,
              companySubscriptionId: input.companySubscriptionId,
              subscriptionPlanId: input.subscriptionPlanId,
              subscriptionPlanPriceId: input.subscriptionPlanPriceId,
              purpose: input.purpose,
              billingMode: BillingMode.MANUAL,
              billingCycle: input.billingCycle,
              totalAmountInCents: input.amountInCents,
              currency: input.currency,
              status: SubscriptionInvoiceStatus.OPEN,
            },
            orderBy: [{ createdAt: 'desc' }],
          });

    if (existingInvoice) {
      return this.prisma.subscriptionInvoice.update({
        where: { id: existingInvoice.id },
        data: {
          dueAt: input.periodStart,
          periodStartAt: input.periodStart,
          periodEndAt: input.periodEnd,
        },
      });
    }

    const invoice = await this.prisma.subscriptionInvoice.create({
      data: {
        companyId: input.companyId,
        ownerUserId: input.ownerUserId,
        companySubscriptionId: input.companySubscriptionId,
        subscriptionPlanId: input.subscriptionPlanId,
        subscriptionPlanPriceId: input.subscriptionPlanPriceId,
        billingProvider: BillingProvider.PAYMONGO,
        status: SubscriptionInvoiceStatus.OPEN,
        purpose: input.purpose,
        billingMode: BillingMode.MANUAL,
        billingReason: input.purpose.toLowerCase(),
        planCode: input.planCode,
        planName: input.planName,
        billingCycle: input.billingCycle,
        description: input.description,
        quantity: 1,
        unitAmountInCents: input.amountInCents,
        subtotalInCents: input.amountInCents,
        discountInCents: 0,
        taxInCents: 0,
        totalAmountInCents: input.amountInCents,
        amountDueInCents: input.amountInCents,
        amountPaidInCents: 0,
        currency: input.currency,
        issuedAt: new Date(),
        dueAt: input.periodStart,
        periodStartAt: input.periodStart,
        periodEndAt: input.periodEnd,
      },
    });

    return this.prisma.subscriptionInvoice.update({
      where: {
        id: invoice.id,
      },
      data: {
        invoiceNumber: `GBN-INV-${invoice.id}`,
      },
    });
  }

  private async findReusableManualCheckoutAttempt(invoiceId: number) {
    return this.prisma.billingPaymentAttempt.findFirst({
      where: {
        subscriptionInvoiceId: invoiceId,
        status: BillingPaymentAttemptStatus.AWAITING_PAYMENT,
        applicationStatus: BillingApplicationStatus.PENDING,
      },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  private async ensureReusableCheckoutAttemptStillExists(attempt: { id: number; externalCheckoutSessionId: string | null }) {
    if (!attempt.externalCheckoutSessionId) {
      return false;
    }

    try {
      await this.paymongoService.retrieveCheckoutSession(attempt.externalCheckoutSessionId);
      return true;
    } catch (error) {
      if (this.isPaymongoNotFound(error)) {
        await this.prisma.billingPaymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: BillingPaymentAttemptStatus.EXPIRED,
            expiredAt: new Date(),
            applicationError: 'PayMongo checkout session was not found for the current provider key; a new checkout can be created.',
          },
        });
        this.logger.warn(`Manual checkout attempt ${attempt.id} references missing PayMongo session ${attempt.externalCheckoutSessionId}; marked expired.`);

        return false;
      }

      this.logger.warn(
        `Could not verify reusable manual checkout attempt ${attempt.id}; keeping existing checkout session. ${
          error instanceof Error ? error.message : 'Unknown provider error.'
        }`,
      );
      return true;
    }
  }

  private isPaymongoNotFound(error: unknown) {
    return error instanceof PaymongoRequestException && (error.context.status === 404 || error.context.code === 'not_found');
  }

  private async createManualPaymentAttempt(input: {
    invoiceId: number;
    companyId: number;
    ownerUserId: number | null;
    companySubscriptionId: number | null;
    subscriptionPlanId: number;
    subscriptionPlanPriceId: number;
    purpose: BillingPaymentPurpose;
    amountInCents: number;
    currency: string;
    successUrl: string;
    cancelUrl: string;
    billingCycle: BillingCycle;
    planCode: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const latestAttempt = await tx.billingPaymentAttempt.findFirst({
        where: {
          subscriptionInvoiceId: input.invoiceId,
        },
        orderBy: {
          attemptNumber: 'desc',
        },
        select: {
          attemptNumber: true,
          status: true,
        },
      });

      if (latestAttempt?.status === BillingPaymentAttemptStatus.PAID) {
        throw new BadRequestException('This invoice already has a confirmed payment.');
      }

      return tx.billingPaymentAttempt.create({
        data: {
          subscriptionInvoiceId: input.invoiceId,
          companyId: input.companyId,
          ownerUserId: input.ownerUserId,
          companySubscriptionId: input.companySubscriptionId,
          subscriptionPlanId: input.subscriptionPlanId,
          subscriptionPlanPriceId: input.subscriptionPlanPriceId,
          purpose: input.purpose,
          billingMode: BillingMode.MANUAL,
          status: BillingPaymentAttemptStatus.PENDING,
          applicationStatus: BillingApplicationStatus.PENDING,
          billingProvider: BillingProvider.PAYMONGO,
          attemptNumber: (latestAttempt?.attemptNumber ?? 0) + 1,
          amountInCents: input.amountInCents,
          currency: input.currency,
          successUrl: input.successUrl,
          cancelUrl: input.cancelUrl,
          metadata: {
            billing_mode: BillingMode.MANUAL,
            payment_purpose: input.purpose,
            environment: this.configService.get<string>('APP_ENV') ?? 'unknown',
            company_id: input.companyId,
            owner_user_id: input.ownerUserId,
            company_subscription_id: input.companySubscriptionId,
            subscription_plan_id: input.subscriptionPlanId,
            subscription_plan_price_id: input.subscriptionPlanPriceId,
            subscription_plan_code: input.planCode,
            billing_cycle: input.billingCycle,
            local_invoice_id: input.invoiceId,
          },
        },
      });
    });
  }

  private getCheckoutUrlFromProviderPayload(payload: Prisma.JsonValue | null) {
    const data = readProviderResponseData(readProviderObject(payload));
    const attributes = readProviderResponseAttributes(data);

    return readProviderString(attributes.checkout_url) ?? readProviderString(attributes.url);
  }

  private mapSubscriptionInvoice(invoice: {
    id: number;
    externalInvoiceId: string | null;
    externalPaymentIntentId: string | null;
    status: SubscriptionInvoiceStatus;
    billingReason: string | null;
    currency: string;
    amountDueInCents: number | null;
    amountPaidInCents: number | null;
    dueAt: Date | null;
    paidAt: Date | null;
    finalizedAt: Date | null;
    periodStartAt: Date | null;
    periodEndAt: Date | null;
  }) {
    return {
      id: invoice.id,
      externalInvoiceId: invoice.externalInvoiceId,
      externalPaymentIntentId: invoice.externalPaymentIntentId,
      status: invoice.status,
      billingReason: invoice.billingReason,
      currency: invoice.currency,
      amountDueInCents: invoice.amountDueInCents,
      amountPaidInCents: invoice.amountPaidInCents,
      dueAt: invoice.dueAt,
      paidAt: invoice.paidAt,
      finalizedAt: invoice.finalizedAt,
      periodStartAt: invoice.periodStartAt,
      periodEndAt: invoice.periodEndAt,
    };
  }

  private normalizeSubscriptionInvoiceStatus(status?: string | null) {
    switch (status?.trim().toLowerCase()) {
      case 'draft':
        return SubscriptionInvoiceStatus.DRAFT;
      case 'paid':
      case 'succeeded':
        return SubscriptionInvoiceStatus.PAID;
      case 'void':
      case 'voided':
        return SubscriptionInvoiceStatus.VOID;
      case 'expired':
        return SubscriptionInvoiceStatus.EXPIRED;
      case 'uncollectible':
        return SubscriptionInvoiceStatus.UNCOLLECTIBLE;
      case 'open':
      default:
        return SubscriptionInvoiceStatus.OPEN;
    }
  }

  addBillingInterval(start: Date, input: { intervalCount: number; intervalUnit: 'DAY' | 'MONTH' | 'YEAR' }) {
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

  async attachPaymentMethod(user: AuthUser, subscriptionId: number, dto: AttachCompanySubscriptionPaymentMethodDto) {
    const companyId = this.getCompanyId(user);
    this.assertCompanyAdmin(user);

    return this.attachPaymentMethodForCompany({
      companyId,
      ownerUserId: user.id,
      subscriptionId,
      paymentMethodId: dto.paymentMethodId,
    });
  }

  async attachPaymentMethodForCompany(input: { companyId: number; ownerUserId: number; subscriptionId: number; paymentMethodId: string }) {
    const companyId = input.companyId;

    const subscription = await this.prisma.companySubscription.findFirst({
      where: {
        id: input.subscriptionId,
        companyId,
      },
      include: companySubscriptionDetailsInclude,
    });

    if (!subscription) {
      throw new NotFoundException('Subscription not found.');
    }

    if (!subscription.latestPaymentIntentId) {
      throw new BadRequestException('This subscription does not have a PayMongo payment intent to attach to.');
    }

    await this.assertPaymentMethodAvailableForOwner({
      ownerUserId: input.ownerUserId,
      paymentMethodId: input.paymentMethodId,
    });

    const remotePaymentIntent = await this.paymongoService.attachPaymentIntent(subscription.latestPaymentIntentId, input.paymentMethodId.trim());

    const remotePaymentIntentData = readProviderResponseData(remotePaymentIntent);
    const remotePaymentIntentAttributes = readProviderResponseAttributes(remotePaymentIntentData);
    const latestPayment = readFirstProviderArrayObject(remotePaymentIntentAttributes.payments);
    const latestPaymentAttributes = readProviderObject(latestPayment?.attributes);
    const paymentMethodDetails = readProviderObject(latestPaymentAttributes?.payment_method_details);
    const card = readProviderObject(paymentMethodDetails?.card);
    const redirect = readProviderObject(remotePaymentIntentAttributes.next_action)?.redirect;
    const redirectUrl = readProviderString(readProviderObject(redirect)?.url);

    await this.upsertDefaultPaymentMethod(this.prisma, {
      companyId,
      ownerUserId: input.ownerUserId,
      subscriptionId: subscription.id,
      paymentMethodId: input.paymentMethodId,
      type: readProviderString(paymentMethodDetails?.type) ?? 'unknown',
      brand: readProviderString(card?.brand),
      last4: readProviderString(card?.last4),
      expMonth: readProviderNumber(card?.exp_month),
      expYear: readProviderNumber(card?.exp_year),
      rawProviderPayload: remotePaymentIntent as Prisma.InputJsonValue,
    });

    await this.prisma.companySubscription.update({
      where: {
        id: subscription.id,
      },
      data: {
        externalPaymentMethodId: input.paymentMethodId.trim(),
        rawProviderPayload: remotePaymentIntent as Prisma.InputJsonValue,
      },
    });

    const updatedSubscription = await this.prisma.companySubscription.findUniqueOrThrow({
      where: { id: subscription.id },
      include: companySubscriptionDetailsInclude,
    });

    return {
      message: 'Payment method attached. Wait for webhook confirmation before treating the subscription as active.',
      subscription: mapCompanySubscription(updatedSubscription),
      paymentIntent: {
        id: readProviderString(remotePaymentIntentData.id),
        status: readProviderString(remotePaymentIntentAttributes.status),
        redirectUrl,
      },
    };
  }

  private async assertPaymentMethodAvailableForOwner(input: { ownerUserId: number; paymentMethodId: string }) {
    const existingPaymentMethod = await this.prisma.billingPaymentMethod.findUnique({
      where: {
        externalPaymentMethodId: input.paymentMethodId.trim(),
      },
      select: {
        ownerUserId: true,
      },
    });

    if (existingPaymentMethod && existingPaymentMethod.ownerUserId !== input.ownerUserId) {
      throw new ForbiddenException('This saved payment method is not available to this admin account.');
    }
  }

  private async upsertDefaultPaymentMethod(
    prisma: Prisma.TransactionClient,
    input: {
      companyId: number;
      ownerUserId: number;
      subscriptionId: number;
      paymentMethodId: string;
      type: string;
      brand?: string | null;
      last4?: string | null;
      expMonth?: number | null;
      expYear?: number | null;
      metadata?: Prisma.InputJsonValue;
      rawProviderPayload?: Prisma.InputJsonValue;
    },
  ) {
    const paymentMethodId = input.paymentMethodId.trim();

    await prisma.billingPaymentMethod.upsert({
      where: {
        externalPaymentMethodId: paymentMethodId,
      },
      update: {
        companyId: input.companyId,
        ownerUserId: input.ownerUserId,
        companySubscriptionId: input.subscriptionId,
        isDefault: true,
        type: input.type,
        brand: input.brand ?? null,
        last4: input.last4 ?? null,
        expMonth: input.expMonth ?? null,
        expYear: input.expYear ?? null,
        metadata: input.metadata,
        rawProviderPayload: input.rawProviderPayload,
      },
      create: {
        companyId: input.companyId,
        ownerUserId: input.ownerUserId,
        companySubscriptionId: input.subscriptionId,
        billingProvider: BillingProvider.PAYMONGO,
        externalPaymentMethodId: paymentMethodId,
        isDefault: true,
        type: input.type,
        brand: input.brand ?? null,
        last4: input.last4 ?? null,
        expMonth: input.expMonth ?? null,
        expYear: input.expYear ?? null,
        metadata: input.metadata,
        rawProviderPayload: input.rawProviderPayload,
      },
    });

    await prisma.billingPaymentMethod.updateMany({
      where: {
        companySubscriptionId: input.subscriptionId,
        externalPaymentMethodId: {
          not: paymentMethodId,
        },
      },
      data: {
        isDefault: false,
      },
    });
  }

  async supersedeOnboardingSubscriptionsForPlanChange(input: { companyId: number; nextPlanId: number; nextBillingCycle: BillingCycle }) {
    const company = await this.prisma.company.findFirst({
      where: {
        id: input.companyId,
        status: CompanyStatus.PROVISIONING,
      },
      select: {
        id: true,
      },
    });

    if (!company) {
      return;
    }

    const subscriptions = await this.prisma.companySubscription.findMany({
      where: {
        companyId: input.companyId,
        status: {
          in: [SubscriptionStatus.INCOMPLETE, SubscriptionStatus.TRIALING],
        },
        OR: [
          {
            subscriptionPlanId: {
              not: input.nextPlanId,
            },
          },
          {
            billingCycle: {
              not: input.nextBillingCycle,
            },
          },
        ],
      },
      select: {
        id: true,
        status: true,
        externalSubscriptionId: true,
      },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    });

    for (const subscription of subscriptions) {
      let remoteCancellation: Record<string, unknown> | null = null;

      if (subscription.externalSubscriptionId) {
        remoteCancellation = await this.paymongoService.cancelSubscription(subscription.externalSubscriptionId);
      }

      await this.prisma.$transaction(async (tx) => {
        await tx.companySubscription.update({
          where: {
            id: subscription.id,
          },
          data: {
            cancelAtPeriodEnd: false,
            canceledAt: new Date(),
            status: subscription.status === SubscriptionStatus.INCOMPLETE ? SubscriptionStatus.INCOMPLETE_CANCELED : SubscriptionStatus.CANCELED,
            failureCode: 'superseded_by_onboarding_plan_change',
            failureMessage: 'Subscription was superseded by an onboarding plan change.',
            ...(remoteCancellation
              ? {
                  rawProviderPayload: remoteCancellation as Prisma.InputJsonValue,
                }
              : {}),
          },
        });

        await tx.billingPaymentMethod.updateMany({
          where: {
            companySubscriptionId: subscription.id,
          },
          data: {
            isDefault: false,
          },
        });
      });
    }
  }

  async cancelSubscription(user: AuthUser, subscriptionId: number, dto: CancelCompanySubscriptionDto) {
    const companyId = this.getCompanyId(user);
    this.assertCompanyAdmin(user);

    const subscription = await this.prisma.companySubscription.findFirst({
      where: {
        id: subscriptionId,
        companyId,
      },
      include: companySubscriptionDetailsInclude,
    });

    if (!subscription) {
      throw new NotFoundException('Subscription not found.');
    }

    let remoteCancellation: Record<string, unknown> | null = null;

    if (subscription.externalSubscriptionId) {
      remoteCancellation = await this.paymongoService.cancelSubscription(subscription.externalSubscriptionId);
    }

    const updatedSubscription = await this.prisma.companySubscription.update({
      where: {
        id: subscription.id,
      },
      data: {
        cancelAtPeriodEnd: dto.cancelAtPeriodEnd ?? false,
        canceledAt: new Date(),
        status: subscription.externalSubscriptionId ? subscription.status : SubscriptionStatus.CANCELED,
        ...(remoteCancellation
          ? {
              rawProviderPayload: remoteCancellation as Prisma.InputJsonValue,
            }
          : {}),
      },
      include: companySubscriptionDetailsInclude,
    });

    return {
      message: 'Subscription cancellation requested. Final local status should still be confirmed by webhook updates.',
      subscription: mapCompanySubscription(updatedSubscription),
    };
  }

  private async ensureBillingCustomer(input: {
    companyId: number;
    ownerUserId: number;
    companyName: string;
    ownerFirstName?: string | null;
    ownerLastName?: string | null;
    contactNumber?: string | null;
    preferredEmail?: string | null;
    fallbackEmail: string;
  }) {
    const existingCustomer = await this.prisma.billingCustomer.findUnique({
      where: {
        companyId_billingProvider: {
          companyId: input.companyId,
          billingProvider: BillingProvider.PAYMONGO,
        },
      },
    });

    if (existingCustomer) {
      return existingCustomer;
    }

    const normalizedPhone = this.normalizePaymongoPhone(input.contactNumber);
    const preferredEmail = input.preferredEmail ? (normalizeEmail(input.preferredEmail) as string) : null;
    const customerEmail = preferredEmail ?? input.fallbackEmail;
    const existingOwnerCustomer = await this.prisma.billingCustomer.findFirst({
      where: {
        ownerUserId: input.ownerUserId,
        billingProvider: BillingProvider.PAYMONGO,
        email: customerEmail,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (existingOwnerCustomer) {
      return existingOwnerCustomer;
    }

    const { firstName, lastName } = this.resolveCustomerName({
      companyName: input.companyName,
      ownerFirstName: input.ownerFirstName,
      ownerLastName: input.ownerLastName,
    });

    let remoteCustomer: Record<string, unknown> | null = null;

    try {
      remoteCustomer = await this.paymongoService.createCustomer({
        email: customerEmail,
        firstName,
        lastName,
        name: input.companyName,
        phone: normalizedPhone,
        metadata: {
          company_id: input.companyId,
          owner_user_id: input.ownerUserId,
        },
      });
    } catch (error) {
      if (!this.isExistingCustomerEmailError(error)) {
        throw error;
      }

      remoteCustomer = await this.paymongoService.retrieveCustomerByEmail(customerEmail);
    }

    if (!remoteCustomer) {
      throw new BadRequestException('PayMongo customer lookup did not return a customer payload.');
    }

    const remoteCustomerData = readProviderResponseData(remoteCustomer);
    const remoteCustomerAttributes = readProviderResponseAttributes(remoteCustomerData);
    const externalCustomerId = readProviderString(remoteCustomerData.id);

    if (!externalCustomerId) {
      throw new BadRequestException('PayMongo customer response did not include an id.');
    }

    const existingExternalCustomer = await this.prisma.billingCustomer.findUnique({
      where: {
        externalCustomerId,
      },
    });

    if (existingExternalCustomer) {
      return existingExternalCustomer;
    }

    return this.prisma.billingCustomer.create({
      data: {
        companyId: input.companyId,
        ownerUserId: input.ownerUserId,
        billingProvider: BillingProvider.PAYMONGO,
        externalCustomerId,
        email: readProviderString(remoteCustomerAttributes.email) ?? customerEmail,
        name: readProviderString(remoteCustomerAttributes.name) ?? `${firstName} ${lastName}`.trim(),
        phone: readProviderString(remoteCustomerAttributes.phone) ?? normalizedPhone,
        metadata: {
          companyId: input.companyId,
          ownerUserId: input.ownerUserId,
        },
        rawProviderPayload: remoteCustomer as Prisma.InputJsonValue,
      },
    });
  }

  private async ensureExternalPlanId(
    plan: {
      id: number;
      code: string;
      name: string;
      description: string | null;
      currency: string;
      trialDays: number;
    },
    planPrice: {
      id: number;
      billingCycle: BillingCycle;
      intervalCount: number;
      intervalUnit: 'DAY' | 'MONTH' | 'YEAR';
      priceInCents: number;
      externalPlanId: string | null;
    },
    billingCycle: BillingCycle,
  ) {
    if (planPrice.externalPlanId) {
      return planPrice.externalPlanId;
    }

    const remotePlan = await this.paymongoService.createPlan({
      name: `${plan.name} ${this.getBillingCycleLabel(billingCycle)}`,
      description: plan.description,
      amountInCents: planPrice.priceInCents,
      currency: plan.currency,
      interval: this.getProviderInterval(planPrice.intervalUnit),
      intervalCount: planPrice.intervalCount,
      trialDays: plan.trialDays,
      metadata: {
        local_plan_code: plan.code,
        local_plan_price_id: planPrice.id,
        local_billing_cycle: billingCycle,
      },
    });

    const remotePlanData = readProviderResponseData(remotePlan);
    const externalPlanId = readProviderString(remotePlanData.id);

    if (!externalPlanId) {
      throw new BadRequestException('PayMongo plan response did not include an id.');
    }

    await this.prisma.subscriptionPlanPrice.update({
      where: {
        id: planPrice.id,
      },
      data: {
        externalPlanId,
        billingMetadata: remotePlan as Prisma.InputJsonValue,
      },
    });

    return externalPlanId;
  }

  private getBillingCycleLabel(billingCycle: BillingCycle) {
    switch (billingCycle) {
      case BillingCycle.MONTHLY:
        return 'Monthly';
      case BillingCycle.QUARTERLY:
        return 'Quarterly';
      case BillingCycle.YEARLY:
        return 'Yearly';
    }
  }

  private withQueryParams(url: string, params: Record<string, string>) {
    const parsedUrl = new URL(url);

    for (const [key, value] of Object.entries(params)) {
      parsedUrl.searchParams.set(key, value);
    }

    return parsedUrl.toString();
  }

  private getProviderInterval(intervalUnit: 'DAY' | 'MONTH' | 'YEAR') {
    if (intervalUnit === 'DAY') {
      throw new BadRequestException('Daily billing intervals are not supported by PayMongo plans.');
    }

    return intervalUnit === 'MONTH' ? 'month' : 'year';
  }

  private async getCompanyAdminEmail(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
      },
    });

    if (!user?.email) {
      throw new NotFoundException('User email not found for billing setup.');
    }

    return normalizeEmail(user.email) as string;
  }

  private normalizePaymongoPhone(value: string | null | undefined) {
    if (!value) {
      return undefined;
    }

    const digitsOnly = value.replace(/\D/g, '');

    if (digitsOnly.startsWith('63') && digitsOnly.length >= 12) {
      return `+${digitsOnly}`;
    }

    if (digitsOnly.startsWith('0') && digitsOnly.length >= 11) {
      return `+63${digitsOnly.slice(1)}`;
    }

    if (digitsOnly.length >= 10) {
      return `+63${digitsOnly.slice(-10)}`;
    }

    return undefined;
  }

  private resolveCustomerName(input: { companyName: string; ownerFirstName?: string | null; ownerLastName?: string | null }) {
    const firstName = input.ownerFirstName?.trim();
    const lastName = input.ownerLastName?.trim();

    if (firstName && lastName) {
      return { firstName, lastName };
    }

    const companyWords = input.companyName.trim().split(/\s+/).filter(Boolean);

    return {
      firstName: companyWords[0] ?? 'Company',
      lastName: companyWords.slice(1).join(' ') || 'Customer',
    };
  }

  private isExistingCustomerEmailError(error: unknown) {
    if (!(error instanceof Error)) {
      return false;
    }

    if (error instanceof PaymongoRequestException && error.context.code === 'resource_already_exists' && error.context.source === 'data.attributes.email') {
      return true;
    }

    return error.message.includes('A customer with this email already exists');
  }

  private getCompanyId(user: AuthUser) {
    if (!user.companyId) {
      throw new ForbiddenException('An active company context is required.');
    }

    return user.companyId;
  }

  private assertCompanyAdmin(user: AuthUser) {
    if (user.role === AppRole.SUPER_ADMIN) {
      return;
    }

    if (user.membershipRole !== MembershipRole.ADMIN) {
      throw new ForbiddenException('Only company admins can manage billing.');
    }
  }
}
