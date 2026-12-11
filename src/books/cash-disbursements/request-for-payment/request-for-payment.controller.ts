import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateRequestForPaymentDto } from './dto/create-request-for-payment.dto';
import { GetRequestForPaymentCopyFromCandidatesQueryDto } from './dto/get-request-for-payment-copy-from-candidates-query.dto';
import { GetRequestForPaymentListQueryDto } from './dto/get-request-for-payment-list-query.dto';
import { RequestForPaymentListResponseDto, RequestForPaymentResponseDto } from './dto/request-for-payment-response.dto';
import { UpdateRequestForPaymentDto } from './dto/update-request-for-payment.dto';
import { UpdateRequestForPaymentStatusDto } from './dto/update-request-for-payment-status.dto';
import { RequestForPaymentService } from './request-for-payment.service';
import { RequestForPaymentCopySourceService } from './copy-from/request-for-payment-copy-source.service';
import { GetRequestForPaymentVoucherCandidatesQueryDto } from './copy-from/dto/get-request-for-payment-voucher-candidates-query.dto';
import { RequestForPaymentVoucherCandidatesResponseDto } from './copy-from/dto/request-for-payment-voucher-candidate-response.dto';

@ApiTags('Request for Payment')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'cash-disbursements/request-for-payment', version: '1' })
export class RequestForPaymentController {
  constructor(
    private readonly service: RequestForPaymentService,
    private readonly copySourceService: RequestForPaymentCopySourceService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List Requests for Payment with pagination and filtering' })
  @ApiOkResponse({ type: RequestForPaymentListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetRequestForPaymentListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get('copy-from/candidates')
  @ApiOperation({ summary: 'List posted Purchase Orders and Accounts Payable Vouchers available to copy into a Request for Payment' })
  @ApiOkResponse({ description: 'Source documents with stable record and line IDs.' })
  findCopyFromCandidates(@CurrentUser() user: AuthUser, @Query() query: GetRequestForPaymentCopyFromCandidatesQueryDto) {
    return this.service.findCopyFromCandidates(user, query);
  }

  @Get('voucher-sources/candidates')
  @ApiOperation({ summary: 'List approved Requests for Payment that a Cash or Disbursement Voucher can pay, with remaining balances' })
  @ApiOkResponse({ type: RequestForPaymentVoucherCandidatesResponseDto })
  findVoucherSourceCandidates(@CurrentUser() user: AuthUser, @Query() query: GetRequestForPaymentVoucherCandidatesQueryDto) {
    return this.copySourceService.findCandidates(user, query);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get approval history for a Request for Payment' })
  @ApiOkResponse({ description: 'Request for Payment approval history retrieved.' })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get Request for Payment audit trail' })
  @ApiOkResponse({ description: 'Request for Payment audit trail retrieved.' })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.service.getAuditTrail(user, id, all === 'true');
  }

  @Post(':id/view')
  @ApiOperation({ summary: 'Record a Request for Payment view' })
  @ApiOkResponse({ description: 'Request for Payment view recorded.' })
  recordView(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('mode') mode?: string) {
    return this.service.recordView(user, id, mode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get Request for Payment details by ID' })
  @ApiOkResponse({ type: RequestForPaymentResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a Request for Payment' })
  @ApiCreatedResponse({ type: RequestForPaymentResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRequestForPaymentDto) {
    return this.service.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update existing request for payment record' })
  @ApiOkResponse({ type: RequestForPaymentResponseDto })
  updatePut(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateRequestForPaymentDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a Request for Payment' })
  @ApiOkResponse({ type: RequestForPaymentResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateRequestForPaymentDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update Request for Payment status' })
  @ApiOkResponse({ type: RequestForPaymentResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateRequestForPaymentStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete a Request for Payment' })
  @ApiOkResponse({ description: 'Deleted successfully' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
