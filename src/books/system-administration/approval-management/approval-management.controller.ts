import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { ApprovalManagementService } from './approval-management.service';
import {
  ApprovalTransactionAuditTrailResponseDto,
  ApprovalManagementModulesResponseDto,
  ApprovalSubmissionPreviewResponseDto,
  ApprovalTransactionResponseDto,
  ApprovalTransactionsResponseDto,
  ApprovalWorkflowResponseDto,
  ApprovalWorkflowsResponseDto,
  UpsertApprovalWorkflowResponseDto,
} from './dto/approval-management-response.dto';
import { ApprovalTransactionActionDto, ReturnApprovalTransactionDto } from './dto/approval-transaction-action.dto';
import { UpsertApprovalWorkflowDto } from './dto/upsert-approval-workflow.dto';
import { ApprovalSubmissionPreviewQueryDto } from './dto/approval-submission-preview-query.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Approval Management')
@Controller({
  path: 'system-administration/approval-management',
  version: '1',
})
export class ApprovalManagementController {
  constructor(private readonly approvalManagement: ApprovalManagementService) {}

  @Get('modules')
  @Throttle({
    default: {
      limit: 120,
      ttl: 60_000,
    },
  })
  @ApiOperation({ summary: 'List transaction modules for approval management' })
  @ApiOkResponse({ type: ApprovalManagementModulesResponseDto })
  findModules() {
    return this.approvalManagement.findTransactionModules();
  }

  @Get('workflows')
  @Throttle({
    default: {
      limit: 120,
      ttl: 60_000,
    },
  })
  @ApiOperation({ summary: 'List approval workflows' })
  @ApiOkResponse({ type: ApprovalWorkflowsResponseDto })
  findWorkflows(@CurrentUser() user: AuthUser) {
    return this.approvalManagement.findWorkflows(user);
  }

  @Put('workflows/:moduleCode')
  @Throttle({
    default: {
      limit: 30,
      ttl: 60_000,
    },
  })
  @ApiOperation({ summary: 'Create or update an approval workflow' })
  @ApiParam({ name: 'moduleCode', type: String })
  @ApiBody({ type: UpsertApprovalWorkflowDto })
  @ApiOkResponse({ type: UpsertApprovalWorkflowResponseDto })
  upsertWorkflow(@CurrentUser() user: AuthUser, @Param('moduleCode') moduleCode: string, @Body() dto: UpsertApprovalWorkflowDto) {
    return this.approvalManagement.upsertWorkflow(user, moduleCode, dto);
  }

  @Patch('workflows/:workflowId/inactivate')
  @Throttle({
    default: {
      limit: 30,
      ttl: 60_000,
    },
  })
  @ApiOperation({ summary: 'Set an approval workflow as inactive' })
  @ApiParam({ name: 'workflowId', type: String })
  @ApiOkResponse({ type: ApprovalWorkflowResponseDto })
  inactivateWorkflow(@CurrentUser() user: AuthUser, @Param('workflowId') workflowId: string) {
    return this.approvalManagement.inactivateWorkflow(user, workflowId);
  }

  @Get('transactions')
  @Throttle({
    default: {
      limit: 120,
      ttl: 60_000,
    },
  })
  @ApiOperation({ summary: 'List approval transactions' })
  @ApiOkResponse({ type: ApprovalTransactionsResponseDto })
  findTransactions(@CurrentUser() user: AuthUser) {
    return this.approvalManagement.findTransactions(user);
  }

  @Get('submission-preview')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Preview the approval outcome of saving a document: next approver, final approver and self-approval' })
  @ApiOkResponse({ type: ApprovalSubmissionPreviewResponseDto })
  getSubmissionPreview(@CurrentUser() user: AuthUser, @Query() query: ApprovalSubmissionPreviewQueryDto) {
    return this.approvalManagement.getSubmissionPreview(user, query.moduleCode, query.amount, query.branchUnitId);
  }

  @Get('transactions/inbox')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'List pending and completed approval transactions for the mobile inbox' })
  @ApiOkResponse({ type: ApprovalTransactionsResponseDto })
  findTransactionInbox(@CurrentUser() user: AuthUser) {
    return this.approvalManagement.findTransactions(user, true);
  }

  @Get('transactions/:moduleId/:referenceId/history')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Get approval action history for a transaction module record' })
  @ApiParam({ name: 'moduleId', type: String })
  @ApiParam({ name: 'referenceId', type: String })
  @ApiOkResponse({ description: 'Approval action history retrieved.' })
  findTransactionHistory(@CurrentUser() user: AuthUser, @Param('moduleId') moduleId: string, @Param('referenceId') referenceId: string) {
    return this.approvalManagement.findTransactionHistory(user, moduleId, referenceId);
  }

  @Get('transactions/:moduleId/:referenceId/audit-trail')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Get audit trail events for an approval transaction' })
  @ApiParam({ name: 'moduleId', type: String })
  @ApiParam({ name: 'referenceId', type: String })
  @ApiOkResponse({ type: ApprovalTransactionAuditTrailResponseDto })
  findTransactionAuditTrail(@CurrentUser() user: AuthUser, @Param('moduleId') moduleId: string, @Param('referenceId') referenceId: string) {
    return this.approvalManagement.findTransactionAuditTrail(user, moduleId, referenceId);
  }

  @Get('notifications')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'List the current user’s approval outcome notifications' })
  @ApiOkResponse({ description: 'Approval outcome notifications retrieved.' })
  findUserNotifications(@CurrentUser() user: AuthUser) {
    return this.approvalManagement.findUserNotifications(user);
  }

  @Patch('notifications/read-all')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Mark all approval outcome notifications as read' })
  @ApiOkResponse({ description: 'Notifications marked as read.' })
  markAllUserNotificationsRead(@CurrentUser() user: AuthUser) {
    return this.approvalManagement.markAllUserNotificationsRead(user);
  }

  @Patch('notifications/:notificationId/read')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Mark one approval outcome notification as read' })
  @ApiParam({ name: 'notificationId', type: String })
  @ApiOkResponse({ description: 'Notification marked as read.' })
  markUserNotificationRead(@CurrentUser() user: AuthUser, @Param('notificationId') notificationId: string) {
    return this.approvalManagement.markUserNotificationRead(user, notificationId);
  }

  @Post('transactions/:transactionId/approve')
  @Throttle({
    default: {
      limit: 30,
      ttl: 60_000,
    },
  })
  @ApiOperation({ summary: 'Approve an approval transaction' })
  @ApiParam({ name: 'transactionId', type: String })
  @ApiBody({ type: ApprovalTransactionActionDto })
  @ApiOkResponse({ type: ApprovalTransactionResponseDto })
  approveTransaction(@CurrentUser() user: AuthUser, @Param('transactionId') transactionId: string, @Body() dto: ApprovalTransactionActionDto) {
    return this.approvalManagement.approveTransaction(user, transactionId, dto);
  }

  @Post('transactions/:transactionId/disapprove')
  @Throttle({
    default: {
      limit: 30,
      ttl: 60_000,
    },
  })
  @ApiOperation({ summary: 'Disapprove an approval transaction' })
  @ApiParam({ name: 'transactionId', type: String })
  @ApiBody({ type: ApprovalTransactionActionDto })
  @ApiOkResponse({ type: ApprovalTransactionResponseDto })
  disapproveTransaction(@CurrentUser() user: AuthUser, @Param('transactionId') transactionId: string, @Body() dto: ApprovalTransactionActionDto) {
    return this.approvalManagement.disapproveTransaction(user, transactionId, dto);
  }

  @Post('transactions/:transactionId/return-for-revision')
  @Throttle({
    default: {
      limit: 30,
      ttl: 60_000,
    },
  })
  @ApiOperation({
    summary: 'Return an approval transaction for revision',
    description: 'Requires a non-empty reason of up to 500 characters.',
  })
  @ApiParam({ name: 'transactionId', type: String })
  @ApiBody({ type: ReturnApprovalTransactionDto })
  @ApiOkResponse({ type: ApprovalTransactionResponseDto })
  returnForRevision(@CurrentUser() user: AuthUser, @Param('transactionId') transactionId: string, @Body() dto: ReturnApprovalTransactionDto) {
    return this.approvalManagement.returnForRevision(user, transactionId, dto);
  }
}
