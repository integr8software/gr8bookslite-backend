import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ReleaseFundVoucherDto, UndoFundVoucherReleaseDto } from '../shared/fund-voucher-release.dto';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CreatePettyCashVoucherDto } from './dto/create-petty-cash-voucher.dto';
import { GetPettyCashVoucherCopyFromCandidatesQueryDto } from './copy-from/dto/get-petty-cash-voucher-copy-from-candidates-query.dto';
import { GetPettyCashVoucherListQueryDto } from './dto/get-petty-cash-voucher-list-query.dto';
import { PettyCashVoucherListResponseDto, PettyCashVoucherResponseDto } from './dto/petty-cash-voucher-response.dto';
import { UpdatePettyCashVoucherDto } from './dto/update-petty-cash-voucher.dto';
import { UpdatePettyCashVoucherStatusDto } from './dto/update-petty-cash-voucher-status.dto';
import { PettyCashVoucherService } from './petty-cash-voucher.service';

@ApiTags('Petty Cash Voucher')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'cash-disbursement/petty-cash-voucher',
  version: '1',
})
export class PettyCashVoucherController {
  constructor(private readonly service: PettyCashVoucherService) {}

  @Get()
  @ApiOperation({ summary: 'List Petty Cash Vouchers with pagination and filtering' })
  @ApiOkResponse({ type: PettyCashVoucherListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetPettyCashVoucherListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get('copy-from/candidates')
  @ApiOperation({ summary: 'List available Petty Cash Vouchers for Petty Cash Replenishment Copy From' })
  @ApiOkResponse({ description: 'Petty Cash Voucher source data for frontend Copy From calculations.' })
  findCopyFromCandidates(@CurrentUser() user: AuthUser, @Query() query: GetPettyCashVoucherCopyFromCandidatesQueryDto) {
    return this.service.findCopyFromCandidates(user, query);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get approval history for a Petty Cash Voucher' })
  @ApiOkResponse({ description: 'Petty Cash Voucher approval history retrieved.' })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get Petty Cash Voucher audit trail' })
  @ApiOkResponse({ description: 'Petty Cash Voucher audit trail retrieved.' })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.service.getAuditTrail(user, id, all === 'true');
  }

  @Post(':id/view')
  @ApiOperation({ summary: 'Record a Petty Cash Voucher view' })
  @ApiOkResponse({ description: 'Petty Cash Voucher view recorded.' })
  recordView(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('mode') mode?: string) {
    return this.service.recordView(user, id, mode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get Petty Cash Voucher details by ID' })
  @ApiOkResponse({ type: PettyCashVoucherResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new Petty Cash Voucher' })
  @ApiCreatedResponse({ type: PettyCashVoucherResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePettyCashVoucherDto) {
    return this.service.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update existing petty cash voucher record' })
  @ApiOkResponse({ type: PettyCashVoucherResponseDto })
  updatePut(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePettyCashVoucherDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an existing Petty Cash Voucher' })
  @ApiOkResponse({ type: PettyCashVoucherResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePettyCashVoucherDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/release')
  @ApiOperation({ summary: 'Release Cash: the custodian hands out the cash of an approved Petty Cash Voucher' })
  @ApiOkResponse({ type: PettyCashVoucherResponseDto })
  release(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReleaseFundVoucherDto) {
    return this.service.release(user, id, dto);
  }

  @Patch(':id/release/undo')
  @ApiOperation({ summary: 'Undo a Release Cash entered by mistake (blocked once replenished)' })
  @ApiOkResponse({ type: PettyCashVoucherResponseDto })
  undoRelease(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UndoFundVoucherReleaseDto) {
    return this.service.undoRelease(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update status of a Petty Cash Voucher' })
  @ApiOkResponse({ type: PettyCashVoucherResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePettyCashVoucherStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete a Petty Cash Voucher' })
  @ApiOkResponse({ description: 'Deleted successfully' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
