import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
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

  @Post(':companyId/add-ons/users/:userId/cancel')
  @ApiOperation({ summary: 'Schedule a user seat add-on to end with the current billing cycle' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  cancelUserAddOn(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Param('userId', ParseIntPipe) userId: number) {
    return this.workspaceBillingSubscriptionsService.setUserCancelAtPeriodEnd(user, companyId, userId, true);
  }

  @Post(':companyId/add-ons/users/:userId/undo-cancel')
  @ApiOperation({ summary: 'Undo a scheduled user seat add-on cancellation' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  undoCancelUserAddOn(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Param('userId', ParseIntPipe) userId: number) {
    return this.workspaceBillingSubscriptionsService.setUserCancelAtPeriodEnd(user, companyId, userId, false);
  }

  @Post(':companyId/add-ons/units/:unitId/cancel')
  @ApiOperation({ summary: 'Schedule a branch or satellite add-on to end with the current billing cycle' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  cancelUnitAddOn(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Param('unitId', ParseIntPipe) unitId: number) {
    return this.workspaceBillingSubscriptionsService.setUnitCancelAtPeriodEnd(user, companyId, unitId, true);
  }

  @Post(':companyId/add-ons/units/:unitId/undo-cancel')
  @ApiOperation({ summary: 'Undo a scheduled branch or satellite add-on cancellation' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  undoCancelUnitAddOn(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Param('unitId', ParseIntPipe) unitId: number) {
    return this.workspaceBillingSubscriptionsService.setUnitCancelAtPeriodEnd(user, companyId, unitId, false);
  }

  @Post(':companyId/add-ons/modules/:grantId/cancel')
  @ApiOperation({ summary: 'Schedule a module add-on to end with the current billing cycle' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  cancelModuleAddOn(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Param('grantId', ParseIntPipe) grantId: number) {
    return this.workspaceBillingSubscriptionsService.setModuleCancelAtPeriodEnd(user, companyId, grantId, true);
  }

  @Post(':companyId/add-ons/modules/:grantId/undo-cancel')
  @ApiOperation({ summary: 'Undo a scheduled module add-on cancellation' })
  @ApiOkResponse({ type: WorkspaceBillingCompanySubscriptionItemResponseDto })
  undoCancelModuleAddOn(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Param('grantId', ParseIntPipe) grantId: number) {
    return this.workspaceBillingSubscriptionsService.setModuleCancelAtPeriodEnd(user, companyId, grantId, false);
  }
}
