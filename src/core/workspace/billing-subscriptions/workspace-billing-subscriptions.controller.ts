import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CreateBillingRefundDto } from '../../billing/dto/create-billing-refund.dto';
import { UpdateWorkspaceBillingPaymentMethodDto } from './dto/update-workspace-billing-payment-method.dto';
import {
  WorkspaceBillingCompanySubscriptionItemResponseDto,
  WorkspaceBillingSubscriptionsResponseDto,
} from './dto/workspace-billing-subscription-response.dto';
import { WorkspaceBillingSubscriptionsService } from './workspace-billing-subscriptions.service';

@ApiTags('Workspace Billing Subscriptions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'workspace/billing-subscriptions',
  version: '1',
})
export class WorkspaceBillingSubscriptionsController {
  constructor(private readonly workspaceBillingSubscriptionsService: WorkspaceBillingSubscriptionsService) {}

  @Get()
  @ApiOperation({ summary: 'List workspace company billing subscriptions and summary metrics' })
  @ApiOkResponse({ type: WorkspaceBillingSubscriptionsResponseDto })
  findAll(@CurrentUser() user: AuthUser) {
    return this.workspaceBillingSubscriptionsService.findAll(user);
  }

  @Patch(':companyId/payment-method')
  @ApiOperation({ summary: 'Update company subscription billing mode and payment method' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  updatePaymentMethod(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Body() dto: UpdateWorkspaceBillingPaymentMethodDto) {
    return this.workspaceBillingSubscriptionsService.updatePaymentMethod(user, companyId, dto);
  }

  @Delete(':companyId/payment-method')
  @ApiOperation({ summary: 'Unlink payment method from company subscription and switch to manual billing' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  unlinkPaymentMethod(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.workspaceBillingSubscriptionsService.unlinkPaymentMethod(user, companyId);
  }

  @Post(':companyId/renew')
  @ApiOperation({ summary: 'Renew company subscription using attached auto-renewal payment method' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  renewSubscription(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.workspaceBillingSubscriptionsService.renewSubscription(user, companyId);
  }

  @Post(':companyId/cancel')
  @ApiOperation({ summary: 'Schedule company subscription cancellation at period end' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  cancelSubscription(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.workspaceBillingSubscriptionsService.cancelSubscription(user, companyId);
  }

  @Post(':companyId/reactivate')
  @ApiOperation({ summary: 'Reactivate a company subscription scheduled for cancellation' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  reactivateSubscription(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.workspaceBillingSubscriptionsService.reactivateSubscription(user, companyId);
  }

  @Post(':companyId/payments/:paymentAttemptId/refund')
  @ApiOperation({ summary: 'Refund a paid billing payment (super admin only)' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  refundPayment(
    @CurrentUser() user: AuthUser,
    @Param('companyId', ParseIntPipe) companyId: number,
    @Param('paymentAttemptId', ParseIntPipe) paymentAttemptId: number,
    @Body() dto: CreateBillingRefundDto,
  ) {
    return this.workspaceBillingSubscriptionsService.refundPayment(user, companyId, paymentAttemptId, dto);
  }

  @Post(':companyId/add-ons/units/:unitId/cancel')
  @ApiOperation({ summary: 'Cancel a branch or satellite add-on by deactivating the unit' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  cancelUnitAddOn(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Param('unitId', ParseIntPipe) unitId: number) {
    return this.workspaceBillingSubscriptionsService.cancelUnitAddOn(user, companyId, unitId);
  }

  @Post(':companyId/add-ons/users/:userId/cancel')
  @ApiOperation({ summary: 'Cancel a user add-on by removing the membership' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  cancelUserAddOn(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Param('userId', ParseIntPipe) userId: number) {
    return this.workspaceBillingSubscriptionsService.cancelUserAddOn(user, companyId, userId);
  }
}
