import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { SalesApprovalHistoryResponseDto, SalesAuditTrailResponseDto } from '../../sales/dto/sales-transaction-history-response.dto';
import {
  CreatePostDatedCheckDto,
  PostDatedCheckDetailResponseDto,
  PostDatedCheckListResponseDto,
  PostDatedCheckMonitoringResponseDto,
  PostDatedCheckNumberSuggestionResponseDto,
  PostDatedCheckPartyResponseDto,
  PostDatedCheckPermissionsResponseDto,
  PostDatedCheckResponseDto,
  PostDatedCheckTypes,
  UpdatePostDatedCheckDto,
} from './dto/post-dated-check.dto';
import { PostDatedCheckService } from './post-dated-check.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Post-Dated Check')
@Controller({ path: 'cash-receipts/post-dated-check', version: '1' })
export class PostDatedCheckController {
  constructor(private readonly checks: PostDatedCheckService) {}

  @Get()
  @ApiOperation({ summary: 'List post-dated check registries and permissions for a branch' })
  @ApiQuery({ name: 'branchUnitId', type: Number })
  @ApiOkResponse({ type: PostDatedCheckListResponseDto })
  list(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.checks.list(user, Number(branchUnitId));
  }

  @Get('monitoring')
  @ApiOperation({ summary: 'List checks of posted lodgments and permissions for a branch' })
  @ApiQuery({ name: 'branchUnitId', type: Number })
  @ApiOkResponse({ type: PostDatedCheckMonitoringResponseDto })
  monitoring(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.checks.monitoring(user, Number(branchUnitId));
  }

  @Get('permissions')
  @ApiOperation({ summary: 'Get registry permissions for a branch' })
  @ApiQuery({ name: 'branchUnitId', type: Number })
  @ApiOkResponse({ type: PostDatedCheckPermissionsResponseDto })
  permissions(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.checks.branchPermissions(user, Number(branchUnitId));
  }

  @Get('parties')
  @ApiOperation({ summary: 'List active customers' })
  @ApiQuery({ name: 'branchUnitId', type: Number })
  @ApiQuery({ name: 'type', enum: PostDatedCheckTypes, required: false, description: 'Release also lists inactive customers with checks on hand.' })
  @ApiOkResponse({ type: PostDatedCheckPartyResponseDto, isArray: true })
  parties(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string, @Query('type') type?: string) {
    return this.checks.parties(user, Number(branchUnitId), type);
  }

  @Get('transaction-number')
  @ApiOperation({ summary: 'Preview the next registry number and input mode' })
  @ApiQuery({ name: 'branchUnitId', type: Number })
  @ApiOkResponse({ type: PostDatedCheckNumberSuggestionResponseDto })
  transactionNumber(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.checks.transactionNumber(user, Number(branchUnitId));
  }

  @Get('available-checks')
  @ApiOperation({ summary: 'List lodged checks of a customer that can be released' })
  @ApiQuery({ name: 'branchUnitId', type: Number })
  @ApiQuery({ name: 'partyId', type: String })
  @ApiQuery({ name: 'excludeRegistryId', type: String, required: false, description: 'Draft release being edited; its own checks stay listed.' })
  @ApiOkResponse({ description: 'Posted lodgment lines; id is the original lodgment detail ID.', type: PostDatedCheckDetailResponseDto, isArray: true })
  availableChecks(
    @CurrentUser() user: AuthUser,
    @Query('branchUnitId') branchUnitId: string,
    @Query('partyId') partyId: string,
    @Query('excludeRegistryId') excludeRegistryId?: string,
  ) {
    return this.checks.availableChecks(user, Number(branchUnitId), partyId, excludeRegistryId);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get registry approval history' })
  @ApiOkResponse({ type: SalesApprovalHistoryResponseDto })
  approvalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.checks.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get registry audit trail' })
  @ApiOkResponse({ type: SalesAuditTrailResponseDto })
  auditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.checks.getAuditTrail(user, id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a post-dated check registry' })
  @ApiParam({ name: 'id', description: 'Registry ID.' })
  @ApiOkResponse({ type: PostDatedCheckResponseDto })
  one(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.checks.one(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a draft registry and reserve its checks' })
  @ApiCreatedResponse({ type: PostDatedCheckResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePostDatedCheckDto) {
    return this.checks.create(user, dto);
  }

  @Patch(':id/submit')
  @ApiOperation({ summary: 'Submit a draft for approval, or post when no approval rule applies. No journal is created.' })
  @ApiOkResponse({ type: PostDatedCheckResponseDto })
  submit(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.checks.submit(user, id);
  }

  @Patch(':id/cancel')
  @ApiOperation({ summary: 'Cancel a draft and free its reserved checks' })
  @ApiOkResponse({ type: PostDatedCheckResponseDto })
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.checks.cancel(user, id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Replace the contents of a draft registry' })
  @ApiOkResponse({ type: PostDatedCheckResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePostDatedCheckDto) {
    return this.checks.update(user, id, dto);
  }
}
