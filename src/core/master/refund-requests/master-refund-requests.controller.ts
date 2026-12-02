import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AppRole } from '../../../common/enums/app-role.enum';
import { RolesGuard } from '../../../common/guards/roles.guard';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { WorkspaceReturnRequestItemResponseDto } from '../../workspace/return-and-refund/dto/workspace-return-and-refund-response.dto';
import { ApproveBillingReturnRequestDto, ListBillingReturnRequestsQueryDto, RejectBillingReturnRequestDto } from './dto/review-billing-return-request.dto';
import { MasterRefundRequestsService } from './master-refund-requests.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
@ApiTags('Master Refund Requests')
@Roles(AppRole.SUPER_ADMIN)
@Controller({
  path: 'master/refund-requests',
  version: '1',
})
export class MasterRefundRequestsController {
  constructor(private readonly masterRefundRequestsService: MasterRefundRequestsService) {}

  @Get()
  @ApiOperation({ summary: 'List return and refund requests across all companies' })
  @ApiOkResponse({ type: [WorkspaceReturnRequestItemResponseDto] })
  list(@Query() query: ListBillingReturnRequestsQueryDto) {
    return this.masterRefundRequestsService.list(query.status);
  }

  @Post(':requestId/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve a return request: refund the edited amount and remove the returned item' })
  @ApiOkResponse({ type: WorkspaceReturnRequestItemResponseDto })
  approve(@CurrentUser() user: AuthUser, @Param('requestId', ParseIntPipe) requestId: number, @Body() dto: ApproveBillingReturnRequestDto) {
    return this.masterRefundRequestsService.approve(user, requestId, dto);
  }

  @Post(':requestId/retry-refund')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Retry the refund of an approved request whose refund failed' })
  @ApiOkResponse({ type: WorkspaceReturnRequestItemResponseDto })
  retryRefund(@CurrentUser() user: AuthUser, @Param('requestId', ParseIntPipe) requestId: number) {
    return this.masterRefundRequestsService.retryRefund(user, requestId);
  }

  @Post(':requestId/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject a return request' })
  @ApiOkResponse({ type: WorkspaceReturnRequestItemResponseDto })
  reject(@CurrentUser() user: AuthUser, @Param('requestId', ParseIntPipe) requestId: number, @Body() dto: RejectBillingReturnRequestDto) {
    return this.masterRefundRequestsService.reject(user, requestId, dto);
  }
}
