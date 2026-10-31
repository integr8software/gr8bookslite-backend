import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CashAdvanceService } from './cash-advance.service';
import { CashAdvanceCopySourceService } from './copy-from/cash-advance-copy-source.service';
import { CashAdvanceSettlementService } from './cash-advance-settlement.service';
import {
  CancelCashAdvanceReleaseDto,
  CashAdvanceLiquidationTransitionDto,
  CreateCashAdvanceLiquidationDto,
  LinkCashAdvanceDocumentDto,
} from './dto/cash-advance-liquidation.dto';
import { CashAdvanceCopyFromCandidatesResponseDto } from './copy-from/dto/cash-advance-copy-from-candidate.dto';
import { GetCashAdvanceCopyFromCandidatesQueryDto } from './copy-from/dto/get-cash-advance-copy-from-candidates-query.dto';
import { CashAdvanceSettlementCandidatesResponseDto, GetCashAdvanceSettlementCandidatesQueryDto } from './dto/cash-advance-settlement-candidates.dto';
import {
  CashAdvanceListResponseDto,
  CashAdvanceSingleResponseDto,
  CreateCashAdvanceDto,
  GetCashAdvanceListQueryDto,
  UpdateCashAdvanceDto,
  UpdateCashAdvanceStatusDto,
} from './dto/cash-advance.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Cash Advances')
@Controller({
  path: 'cash-disbursement/cash-advance',
  version: '1',
})
export class CashAdvanceController {
  constructor(
    private readonly cashAdvanceService: CashAdvanceService,
    private readonly cashAdvanceCopySourceService: CashAdvanceCopySourceService,
    private readonly settlementService: CashAdvanceSettlementService,
  ) {}

  @Get('settlement/candidates')
  @ApiOperation({ summary: 'Get Cash Advances with a refund or reimbursement balance for Copy From' })
  @ApiOkResponse({ description: 'Cash advance settlement candidates retrieved.', type: CashAdvanceSettlementCandidatesResponseDto })
  settlementCandidates(@CurrentUser() user: AuthUser, @Query() query: GetCashAdvanceSettlementCandidatesQueryDto) {
    return this.settlementService.findSettlementCandidates(user, query);
  }

  @Get(':id/settlement')
  @ApiOperation({ summary: 'Get settlement status and balances for a cash advance' })
  @ApiOkResponse({ description: 'Cash advance settlement summary retrieved.' })
  settlement(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.settlementService.summary(user, id);
  }

  @Post(':id/liquidations')
  @ApiOperation({ summary: 'Create a liquidation batch for a cash advance' })
  @ApiCreatedResponse({ description: 'Cash advance liquidation batch created.' })
  createLiquidation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CreateCashAdvanceLiquidationDto) {
    return this.settlementService.createBatch(user, id, dto);
  }

  @Put(':id/liquidations/:batchId')
  @ApiOperation({ summary: 'Update a draft cash advance liquidation batch' })
  @ApiOkResponse({ description: 'Cash advance liquidation batch updated.' })
  updateLiquidation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('batchId') batchId: string, @Body() dto: CreateCashAdvanceLiquidationDto) {
    return this.settlementService.updateBatch(user, id, batchId, dto);
  }

  @Patch(':id/liquidations/:batchId/status')
  @ApiOperation({ summary: 'Transition a cash advance liquidation batch' })
  @ApiOkResponse({ description: 'Cash advance liquidation status updated.' })
  transitionLiquidation(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('batchId') batchId: string,
    @Body() dto: CashAdvanceLiquidationTransitionDto,
  ) {
    return this.settlementService.transition(user, id, batchId, dto);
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

  @Post()
  @ApiOperation({ summary: 'Create a cash advance batch' })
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
