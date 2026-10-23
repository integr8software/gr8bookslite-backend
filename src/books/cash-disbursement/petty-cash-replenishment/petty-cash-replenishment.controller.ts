import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { TransactionNumberSuggestionResponseDto } from '../../../common/dto/transaction-number-suggestion-response.dto';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CreatePettyCashReplenishmentDto } from './dto/create-petty-cash-replenishment.dto';
import { PettyCashReplenishmentCopyFromCandidatesResponseDto } from './copy-from/dto/petty-cash-replenishment-copy-from-candidate.dto';
import { GetPettyCashReplenishmentCopyFromCandidatesQueryDto } from './copy-from/dto/get-petty-cash-replenishment-copy-from-candidates-query.dto';
import { GetPettyCashReplenishmentListQueryDto } from './dto/get-petty-cash-replenishment-list-query.dto';
import { PettyCashReplenishmentListResponseDto, PettyCashReplenishmentResponseDto } from './dto/petty-cash-replenishment-response.dto';
import { UpdatePettyCashReplenishmentDto } from './dto/update-petty-cash-replenishment.dto';
import { UpdatePettyCashReplenishmentStatusDto } from './dto/update-petty-cash-replenishment-status.dto';
import { PettyCashReplenishmentService } from './petty-cash-replenishment.service';
import { PettyCashReplenishmentCopySourceService } from './copy-from/petty-cash-replenishment-copy-source.service';

@ApiTags('Petty Cash Replenishment')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'cash-disbursement/petty-cash-replenishment',
  version: '1',
})
export class PettyCashReplenishmentController {
  constructor(
    private readonly service: PettyCashReplenishmentService,
    private readonly copySourceService: PettyCashReplenishmentCopySourceService,
  ) {}

  @Get('transaction-number')
  @ApiOperation({ summary: 'Suggest a Petty Cash Replenishment transaction number' })
  @ApiOkResponse({ description: 'Petty Cash Replenishment transaction number retrieved.', type: TransactionNumberSuggestionResponseDto })
  @ApiQuery({ name: 'branchUnitId', required: false, type: Number })
  suggestTransactionNumber(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId?: number) {
    return this.service.suggestTransactionNumber(user, branchUnitId);
  }

  @Get()
  @ApiOperation({ summary: 'List Petty Cash Replenishments with pagination and filtering' })
  @ApiOkResponse({ type: PettyCashReplenishmentListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetPettyCashReplenishmentListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get('copy-from/candidates')
  @ApiOperation({ summary: 'List available Petty Cash Replenishments for voucher Copy From' })
  @ApiOkResponse({ description: 'Available Petty Cash Replenishments for Copy From.', type: PettyCashReplenishmentCopyFromCandidatesResponseDto })
  findCopyFromCandidates(@CurrentUser() user: AuthUser, @Query() query: GetPettyCashReplenishmentCopyFromCandidatesQueryDto) {
    return this.copySourceService.findCandidates(user, query);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get approval history for a Petty Cash Replenishment' })
  @ApiOkResponse({ description: 'Petty Cash Replenishment approval history retrieved.' })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get Petty Cash Replenishment audit trail' })
  @ApiOkResponse({ description: 'Petty Cash Replenishment audit trail retrieved.' })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.service.getAuditTrail(user, id, all === 'true');
  }

  @Post(':id/view')
  @ApiOperation({ summary: 'Record a Petty Cash Replenishment view' })
  @ApiOkResponse({ description: 'Petty Cash Replenishment view recorded.' })
  recordView(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('mode') mode?: string) {
    return this.service.recordView(user, id, mode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get Petty Cash Replenishment details by ID' })
  @ApiOkResponse({ type: PettyCashReplenishmentResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new Petty Cash Replenishment' })
  @ApiCreatedResponse({ type: PettyCashReplenishmentResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePettyCashReplenishmentDto) {
    return this.service.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update existing petty cash replenishment record' })
  @ApiOkResponse({ type: PettyCashReplenishmentResponseDto })
  updatePut(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePettyCashReplenishmentDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an existing Petty Cash Replenishment' })
  @ApiOkResponse({ type: PettyCashReplenishmentResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePettyCashReplenishmentDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update status of a Petty Cash Replenishment' })
  @ApiOkResponse({ type: PettyCashReplenishmentResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePettyCashReplenishmentStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete a Petty Cash Replenishment' })
  @ApiOkResponse({ description: 'Deleted successfully' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
