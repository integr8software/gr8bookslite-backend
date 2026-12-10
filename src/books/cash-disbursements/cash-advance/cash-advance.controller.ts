import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CashAdvanceService } from './cash-advance.service';
import { CashAdvanceCopySourceService } from './copy-from/cash-advance-copy-source.service';
import { CashAdvanceSettlementService } from './cash-advance-settlement.service';
import { CashAdvanceAccountingEntriesResponseDto } from './dto/cash-advance-accounting-entries.dto';
import { CancelCashAdvanceReleaseDto, LinkCashAdvanceDocumentDto } from './dto/cash-advance-liquidation.dto';
import { CashAdvanceCopyFromCandidatesResponseDto } from './copy-from/dto/cash-advance-copy-from-candidate.dto';
import { GetCashAdvanceCopyFromCandidatesQueryDto } from './copy-from/dto/get-cash-advance-copy-from-candidates-query.dto';
import {
  CashAdvanceSettlementCandidatesResponseDto,
  CashAdvanceSourceResponseSchema,
  GetCashAdvanceSettlementCandidatesQueryDto,
  GetCashAdvanceReceiptSourceQueryDto,
  GetCashAdvanceVoucherSourceQueryDto,
  GetCashAdvanceProcessSourcesQueryDto,
  CashAdvanceProcessSourcesResponseDto,
} from './dto/cash-advance-settlement-candidates.dto';
import {
  CashAdvanceEmployeeBalancesResponseDto,
  CashAdvanceListResponseDto,
  CashAdvanceQuickEntryResponseDto,
  CashAdvanceSingleResponseDto,
  CreateCashAdvanceDto,
  CreateCashAdvanceQuickEntryDto,
  GetCashAdvanceEmployeeBalancesQueryDto,
  GetCashAdvanceListQueryDto,
  UpdateCashAdvanceDto,
  UpdateCashAdvanceEventDateDto,
  UpdateCashAdvanceStatusDto,
} from './dto/cash-advance.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Cash Advances')
@Controller({
  path: 'cash-disbursements/cash-advance',
  version: '1',
})
export class CashAdvanceController {
  constructor(
    private readonly cashAdvanceService: CashAdvanceService,
    private readonly cashAdvanceCopySourceService: CashAdvanceCopySourceService,
    private readonly settlementService: CashAdvanceSettlementService,
  ) {}

  @Get('employee-balances')
  @ApiOperation({ summary: 'Cash Advance Balance per employee: applicable limit less outstanding advances' })
  @ApiOkResponse({ type: CashAdvanceEmployeeBalancesResponseDto })
  employeeBalances(@CurrentUser() user: AuthUser, @Query() query: GetCashAdvanceEmployeeBalancesQueryDto) {
    return this.cashAdvanceService.getEmployeeBalances(user, {
      partyCodes: query.partyCodes.split(','),
      cashAdvanceTypeId: query.cashAdvanceTypeId,
      branchUnitId: query.branchUnitId,
      excludeId: query.excludeId,
    });
  }

  @Put(':id/event-date')
  @ApiOperation({ summary: 'Record the actual event date for an event-based Cash Advance Type' })
  @ApiOkResponse({ type: CashAdvanceSingleResponseDto })
  updateEventDate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCashAdvanceEventDateDto) {
    return this.cashAdvanceService.updateEventDate(user, id, dto.eventDate);
  }

  @Get('settlement/process-sources')
  @ApiOperation({ summary: 'Get all authorized Cash Advance sources and roles for a process document' })
  @ApiOkResponse({ type: CashAdvanceProcessSourcesResponseDto })
  processSources(@CurrentUser() user: AuthUser, @Query() query: GetCashAdvanceProcessSourcesQueryDto) {
    return this.settlementService.findProcessSources(user, query.documentType, query.documentId);
  }

  @Get('settlement/voucher-source')
  @ApiOperation({ summary: 'Resolve the Cash Advance from voucher foreign keys and source allocations' })
  @ApiOkResponse({
    description: 'Cash Advance source, or null when no unique source is found.',
    schema: CashAdvanceSourceResponseSchema,
  })
  voucherSource(@CurrentUser() user: AuthUser, @Query() query: GetCashAdvanceVoucherSourceQueryDto) {
    return this.settlementService.findVoucherSource(user, query.documentType, query.documentId);
  }

  @Get('settlement/receipt-source')
  @ApiOperation({ summary: 'Resolve a receipt Cash Advance source from its saved settlement link' })
  @ApiOkResponse({
    description: 'Cash Advance source, or null when no matching refund settlement link is found.',
    schema: CashAdvanceSourceResponseSchema,
  })
  receiptSource(@CurrentUser() user: AuthUser, @Query() query: GetCashAdvanceReceiptSourceQueryDto) {
    return this.settlementService.findReceiptSource(user, query.documentType, query.documentId);
  }

  @Get('settlement/candidates')
  @ApiOperation({ summary: 'Get Cash Advances with a refund or reimbursement balance for Copy From' })
  @ApiOkResponse({ description: 'Cash advance settlement candidates retrieved.', type: CashAdvanceSettlementCandidatesResponseDto })
  settlementCandidates(@CurrentUser() user: AuthUser, @Query() query: GetCashAdvanceSettlementCandidatesQueryDto) {
    return this.settlementService.findSettlementCandidates(user, query);
  }

  @Get(':id/accounting-entries')
  @ApiOperation({ summary: 'Get posted accounting entries from linked Cash Advance documents' })
  @ApiOkResponse({ type: CashAdvanceAccountingEntriesResponseDto })
  accountingEntries(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.settlementService.accountingEntries(user, id);
  }

  @Get(':id/settlement')
  @ApiOperation({ summary: 'Get settlement status and balances for a cash advance' })
  @ApiOkResponse({ description: 'Cash advance settlement summary retrieved.' })
  settlement(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.settlementService.summary(user, id);
  }

  @Post(':id/settlement/documents')
  @ApiOperation({ summary: 'Link a settlement document to a cash advance' })
  @ApiCreatedResponse({ description: 'Settlement document linked to the cash advance.' })
  linkSettlementDocument(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: LinkCashAdvanceDocumentDto) {
    return this.settlementService.linkDocument(user, id, dto);
  }

  @Post(':id/settlement/cancel-release')
  @ApiOperation({ summary: 'Cancel the remaining release commitment for a cash advance' })
  @ApiOkResponse({ description: 'Cash advance release remainder cancelled.' })
  cancelReleaseRemainder(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CancelCashAdvanceReleaseDto) {
    return this.settlementService.cancelRemainder(user, id, dto);
  }

  @Post(':id/settlement/close')
  @ApiOperation({ summary: 'Close a reconciled cash advance settlement' })
  @ApiOkResponse({ description: 'Cash advance settlement closed.' })
  closeSettlement(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.settlementService.close(user, id);
  }

  @Post(':id/settlement/reopen')
  @ApiOperation({ summary: 'Reopen a cash advance for reconciliation' })
  @ApiOkResponse({ description: 'Cash advance reopened for reconciliation.' })
  reopenForReconciliation(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.settlementService.reopenForReconciliation(user, id);
  }

  @Get()
  @ApiOperation({ summary: 'Get paginated cash advance records' })
  @ApiOkResponse({ description: 'Cash advance list.', type: CashAdvanceListResponseDto })
  async findAll(@CurrentUser() user: AuthUser, @Query() query: GetCashAdvanceListQueryDto) {
    const result = await this.cashAdvanceService.findAll(user, query);
    return {
      ...result,
      data: await Promise.all(
        result.data.map(async (record) => {
          const summary = await this.settlementService.summary(user, record.id);
          return {
            ...record,
            displayStatus: summary.displayStatus,
            liquidationProgress: summary.liquidationProgress,
            settlementStatus: summary.settlementStatus,
            canManuallyClose: summary.canManuallyClose,
            settlementOutstanding:
              summary.outcome === 'For Refund'
                ? summary.amounts.advanceOutstanding
                : summary.outcome === 'For Reimbursement'
                  ? summary.amounts.reimbursementOutstanding
                  : null,
          };
        }),
      ),
    };
  }

  @Get('copy-from/candidates')
  @ApiOperation({ summary: 'Get available Employee Advances for voucher Copy From' })
  @ApiOkResponse({ description: 'Available Employee Advances for Copy From.', type: CashAdvanceCopyFromCandidatesResponseDto })
  findCopyFromCandidates(@CurrentUser() user: AuthUser, @Query() query: GetCashAdvanceCopyFromCandidatesQueryDto) {
    return this.cashAdvanceCopySourceService.findCandidates(user, query);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get approval history for a cash advance' })
  @ApiOkResponse({ description: 'Cash advance approval history retrieved.' })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.cashAdvanceService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get audit trail for a cash advance' })
  @ApiOkResponse({ description: 'Cash advance audit trail retrieved.' })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.cashAdvanceService.getAuditTrail(user, id, all === 'true');
  }

  @Post(':id/view')
  @ApiOperation({ summary: 'Record a cash advance view' })
  @ApiOkResponse({ description: 'Cash advance view recorded.' })
  recordView(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('mode') mode?: string) {
    return this.cashAdvanceService.recordView(user, id, mode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one cash advance batch' })
  @ApiOkResponse({ description: 'Cash advance record.', type: CashAdvanceSingleResponseDto })
  async findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const result = await this.cashAdvanceService.findOne(user, id);
    return { ...result, data: { ...result.data, displayStatus: (await this.settlementService.summary(user, result.data.id)).displayStatus } };
  }

  @Post('quick-entry')
  @ApiOperation({ summary: 'Create one draft Cash Advance per entry in a single transaction' })
  @ApiCreatedResponse({ description: 'Cash advance drafts created.', type: CashAdvanceQuickEntryResponseDto })
  createQuickEntry(@CurrentUser() user: AuthUser, @Body() dto: CreateCashAdvanceQuickEntryDto) {
    return this.cashAdvanceService.createQuickEntry(user, dto);
  }

  @Post()
  @ApiOperation({ summary: 'Create a cash advance' })
  @ApiCreatedResponse({ description: 'Cash advance created.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCashAdvanceDto) {
    return this.cashAdvanceService.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update a draft cash advance batch' })
  @ApiOkResponse({ description: 'Cash advance updated.' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCashAdvanceDto) {
    return this.cashAdvanceService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update a cash advance batch status' })
  @ApiOkResponse({ description: 'Cash advance status updated.' })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCashAdvanceStatusDto) {
    return this.cashAdvanceService.updateStatus(user, id, dto);
  }

  @Post(':id/submit-approval')
  @ApiOperation({ summary: 'Submit cash advance record for approval' })
  @ApiOkResponse({ description: 'Cash advance submitted for approval.' })
  submitApproval(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.cashAdvanceService.submitApproval(user, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Cancel a cash advance batch' })
  @ApiOkResponse({ description: 'Cash advance cancelled.' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.cashAdvanceService.remove(user, id);
  }
}
