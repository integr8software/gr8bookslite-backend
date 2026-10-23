import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateBillingStatementDto } from './dto/create-billing-statement.dto';
import { GetBillingStatementListQueryDto } from './dto/get-billing-statement-list-query.dto';
import {
  SaveBillingStatementResponseDto,
  BillingStatementContainerResponseDto,
  BillingStatementListResponseDto,
  BillingStatementNumberSuggestionResponseDto,
} from './dto/billing-statement-response.dto';
import { UpdateBillingStatementStatusDto } from './dto/update-billing-statement-status.dto';
import { UpdateBillingStatementDto } from './dto/update-billing-statement.dto';
import { BillingStatementService } from './billing-statement.service';
import { SalesApprovalHistoryResponseDto, SalesAuditTrailResponseDto } from '../dto/sales-transaction-history-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Billing Statement')
@Controller({
  path: 'sales/billing-statement',
  version: '1',
})
export class BillingStatementController {
  constructor(private readonly billingStatementService: BillingStatementService) {}

  @Get()
  @ApiOperation({ summary: 'List billing statements' })
  @ApiOkResponse({ description: 'Billing statements retrieved.', type: BillingStatementListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetBillingStatementListQueryDto) {
    return this.billingStatementService.findAll(user, query);
  }

  @Get('transaction-number')
  @ApiOperation({ summary: 'Suggest a billing statement transaction number' })
  @ApiOkResponse({ description: 'Billing statement transaction number retrieved.', type: BillingStatementNumberSuggestionResponseDto })
  suggestTransactionNumber(@CurrentUser() user: AuthUser, @Query() query: GetBillingStatementListQueryDto) {
    return this.billingStatementService.suggestTransactionNumber(user, query.branchUnitId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a billing statement by ID' })
  @ApiOkResponse({ description: 'Billing statement retrieved.', type: BillingStatementContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: GetBillingStatementListQueryDto) {
    return this.billingStatementService.findOne(user, id, query.branchUnitId);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get billing statement approval history' })
  @ApiOkResponse({ description: 'Billing statement approval history retrieved.', type: SalesApprovalHistoryResponseDto })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.billingStatementService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get billing statement audit trail' })
  @ApiOkResponse({ description: 'Billing statement audit trail retrieved.', type: SalesAuditTrailResponseDto })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.billingStatementService.getAuditTrail(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a billing statement' })
  @ApiCreatedResponse({ description: 'Billing statement created.', type: SaveBillingStatementResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBillingStatementDto) {
    return this.billingStatementService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a billing statement' })
  @ApiOkResponse({ description: 'Billing statement updated.', type: SaveBillingStatementResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateBillingStatementDto) {
    return this.billingStatementService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update a billing statement status' })
  @ApiOkResponse({ description: 'Billing statement status updated.', type: SaveBillingStatementResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateBillingStatementStatusDto) {
    return this.billingStatementService.updateStatus(user, id, dto);
  }
}
