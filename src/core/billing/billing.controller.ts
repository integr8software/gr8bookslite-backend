import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { BillingService } from './billing.service';
import { AttachCompanySubscriptionPaymentMethodDto } from './dto/attach-company-subscription-payment-method.dto';
import {
  AttachPaymentMethodResponseDto,
  BillingPaymentAttemptResponseDto,
  BillingPaymentMethodsResponseDto,
  BillingPlansResponseDto,
  BillingSubscriptionSetupResponseDto,
  CancelSubscriptionResponseDto,
  CurrentSubscriptionResponseDto,
  ManualCheckoutSessionResponseDto,
  SubscribeCompanyResponseDto,
} from './dto/billing-response.dto';
import { CancelCompanySubscriptionDto } from './dto/cancel-company-subscription.dto';
import { AddOnChargeDto, AddOnChargeResponseDto, AddOnQuoteDto, AddOnQuoteResponseDto, UsageAddOnAvailabilityResponseDto } from './dto/add-on-quote.dto';
import { CreateManualCheckoutSessionDto } from './dto/create-manual-checkout-session.dto';
import { SubscribeCompanyDto } from './dto/subscribe-company.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Billing')
@Controller({
  path: 'billing',
  version: '1',
})
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get('plans')
  @ApiOperation({ summary: 'List billing subscription plans' })
  @ApiOkResponse({ type: BillingPlansResponseDto })
  listPlans(@Query('scope') scope?: string) {
    return this.billingService.listPlans(scope);
  }

  @Get('payment-methods')
  @ApiOperation({ summary: 'List saved billing payment methods' })
  @ApiOkResponse({ type: BillingPaymentMethodsResponseDto })
  listPaymentMethods(@CurrentUser() user: AuthUser) {
    return this.billingService.listPaymentMethods(user);
  }

  @Get('subscription-setup')
  @ApiOperation({ summary: 'Get subscription setup details' })
  @ApiOkResponse({ type: BillingSubscriptionSetupResponseDto })
  getSubscriptionSetup(@CurrentUser() user: AuthUser, @Query('scope') scope?: string) {
    return this.billingService.getSubscriptionSetup(user, scope);
  }

  @Get('subscriptions/current')
  @ApiOperation({ summary: 'Get current company subscription' })
  @ApiOkResponse({ type: CurrentSubscriptionResponseDto })
  getCurrentSubscription(@CurrentUser() user: AuthUser) {
    return this.billingService.getCurrentSubscription(user);
  }

  @Post('subscriptions')
  @ApiOperation({ summary: 'Subscribe company to a billing plan' })
  @ApiCreatedResponse({ type: SubscribeCompanyResponseDto })
  subscribeCompany(@CurrentUser() user: AuthUser, @Body() dto: SubscribeCompanyDto) {
    return this.billingService.subscribeCompany(user, dto);
  }

  @Post('checkout-sessions')
  @ApiOperation({ summary: 'Create a manual billing checkout session' })
  @ApiCreatedResponse({ type: ManualCheckoutSessionResponseDto })
  createManualCheckoutSession(@CurrentUser() user: AuthUser, @Body() dto: CreateManualCheckoutSessionDto) {
    return this.billingService.createManualCheckoutSession(user, dto);
  }

  @Get('usage-add-ons/availability')
  @ApiOperation({ summary: 'Whether new branches/satellites and users can be purchased' })
  @ApiOkResponse({ type: UsageAddOnAvailabilityResponseDto })
  getUsageAddOnAvailability() {
    return this.billingService.getUsageAddOnAvailability();
  }

  @Post('add-on-quote')
  @ApiOperation({ summary: 'Quote the prorated charge for adding a user or branch to a company' })
  @ApiCreatedResponse({ type: AddOnQuoteResponseDto })
  getAddOnQuote(@CurrentUser() user: AuthUser, @Body() dto: AddOnQuoteDto) {
    return this.billingService.getAddOnQuote(user, dto);
  }

  @Post('add-on-charge')
  @ApiOperation({ summary: "Charge the company's saved card for a prorated user or branch add-on" })
  @ApiCreatedResponse({ type: AddOnChargeResponseDto })
  chargeAddOn(@CurrentUser() user: AuthUser, @Body() dto: AddOnChargeDto) {
    return this.billingService.chargeAddOnWithSavedCard(user, dto);
  }

  @Get('payment-attempts/:paymentAttemptId')
  @ApiOperation({ summary: 'Get manual billing payment attempt by ID' })
  @ApiOkResponse({ type: BillingPaymentAttemptResponseDto })
  getManualPaymentAttempt(@CurrentUser() user: AuthUser, @Param('paymentAttemptId', ParseIntPipe) paymentAttemptId: number) {
    return this.billingService.getManualPaymentAttempt(user, paymentAttemptId);
  }

  /** @deprecated Use /billing/payment-attempts/:paymentAttemptId. */
  @Get('payment-requests/:paymentRequestId')
  @ApiOperation({ summary: 'Get manual billing payment request by ID' })
  @ApiOkResponse({ type: BillingPaymentAttemptResponseDto })
  getManualPaymentRequest(@CurrentUser() user: AuthUser, @Param('paymentRequestId', ParseIntPipe) paymentRequestId: number) {
    return this.billingService.getManualPaymentAttempt(user, paymentRequestId);
  }

  @Post('payment-attempts/:paymentAttemptId/retry-application')
  @ApiOperation({ summary: 'Retry applying a manual billing payment attempt' })
  @ApiOkResponse({ type: BillingPaymentAttemptResponseDto })
  retryPaymentAttemptApplication(@CurrentUser() user: AuthUser, @Param('paymentAttemptId', ParseIntPipe) paymentAttemptId: number) {
    return this.billingService.retryPaymentAttemptApplication(user, paymentAttemptId);
  }

  @Post('subscriptions/:subscriptionId/attach-payment-method')
  @ApiOperation({ summary: 'Attach payment method to a company subscription' })
  @ApiCreatedResponse({ type: AttachPaymentMethodResponseDto })
  attachPaymentMethod(
    @CurrentUser() user: AuthUser,
    @Param('subscriptionId', ParseIntPipe) subscriptionId: number,
    @Body() dto: AttachCompanySubscriptionPaymentMethodDto,
  ) {
    return this.billingService.attachPaymentMethod(user, subscriptionId, dto);
  }

  @Post('subscriptions/:subscriptionId/cancel')
  @ApiOperation({ summary: 'Cancel a company subscription' })
  @ApiCreatedResponse({ type: CancelSubscriptionResponseDto })
  cancelSubscription(@CurrentUser() user: AuthUser, @Param('subscriptionId', ParseIntPipe) subscriptionId: number, @Body() dto: CancelCompanySubscriptionDto) {
    return this.billingService.cancelSubscription(user, subscriptionId, dto);
  }
}
