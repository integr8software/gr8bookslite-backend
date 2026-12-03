import { Body, Controller, Get, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CreateBillingReturnRequestDto } from './dto/create-billing-return-request.dto';
import { WorkspaceReturnAndRefundResponseDto, WorkspaceReturnRequestItemResponseDto } from './dto/workspace-return-and-refund-response.dto';
import { WorkspaceReturnAndRefundService } from './workspace-return-and-refund.service';

@ApiTags('Workspace Return And Refund')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'workspace/return-and-refund',
  version: '1',
})
export class WorkspaceReturnAndRefundController {
  constructor(private readonly workspaceReturnAndRefundService: WorkspaceReturnAndRefundService) {}

  @Get()
  @ApiOperation({ summary: 'List return requests and returnable paid items for companies the caller administers' })
  @ApiOkResponse({ type: WorkspaceReturnAndRefundResponseDto })
  findAll(@CurrentUser() user: AuthUser) {
    return this.workspaceReturnAndRefundService.findAll(user);
  }

  @Post()
  @ApiOperation({ summary: 'Request a return and refund for a paid add-on or subscription' })
  @ApiCreatedResponse({ type: WorkspaceReturnRequestItemResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBillingReturnRequestDto) {
    return this.workspaceReturnAndRefundService.create(user, dto);
  }

  @Post(':requestId/cancel')
  @ApiOperation({ summary: 'Withdraw a pending return request' })
  @ApiCreatedResponse({ type: WorkspaceReturnRequestItemResponseDto })
  cancel(@CurrentUser() user: AuthUser, @Param('requestId', ParseIntPipe) requestId: number) {
    return this.workspaceReturnAndRefundService.cancel(user, requestId);
  }
}
