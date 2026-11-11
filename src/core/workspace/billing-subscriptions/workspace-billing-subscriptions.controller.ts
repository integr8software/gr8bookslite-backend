import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { WorkspaceBillingSubscriptionsResponseDto } from './dto/workspace-billing-subscription-response.dto';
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
}
