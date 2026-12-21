import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { BankDepositService } from './bank-deposit.service';
import {
  AvailableBankDepositReceiptResponseDto,
  BankDepositBankResponseDto,
  BankDepositNumberSuggestionResponseDto,
  BankDepositResponseDto,
  CreateBankDepositDto,
  UpdateBankDepositAttachmentsDto,
} from './dto/bank-deposit.dto';
import { SalesApprovalHistoryResponseDto, SalesAuditTrailResponseDto } from '../../sales/dto/sales-transaction-history-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Bank Deposit')
@Controller({ path: 'cash-receipts/bank-deposit', version: '1' })
export class BankDepositController {
  constructor(private readonly deposits: BankDepositService) {}

  @Get()
  @ApiOperation({ summary: 'List bank deposits for a branch' })
  @ApiQuery({ name: 'branchUnitId', type: Number, description: 'Active company branch ID.' })
  @ApiOkResponse({ description: 'Bank deposits for the branch.', type: BankDepositResponseDto, isArray: true })
  list(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.deposits.list(user, Number(branchUnitId));
  }

  @Get('available-receipts')
  @ApiOperation({ summary: 'List posted cash receipts available for deposit' })
  @ApiQuery({ name: 'branchUnitId', type: Number, description: 'Active company branch ID.' })
  @ApiOkResponse({ description: 'Eligible, unreserved official and collection receipts.', type: AvailableBankDepositReceiptResponseDto, isArray: true })
  available(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.deposits.availableReceipts(user, Number(branchUnitId));
  }

  @Get('transaction-number')
  @ApiOperation({ summary: 'Preview the next Bank Deposit number and input mode' })
  @ApiQuery({ name: 'branchUnitId', type: Number })
  @ApiOkResponse({ description: 'Current BD input mode and non-reserving number preview.', type: BankDepositNumberSuggestionResponseDto })
  transactionNumber(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.deposits.transactionNumber(user, Number(branchUnitId));
  }

  @Get('banks')
  @ApiOperation({ summary: 'List active company bank accounts' })
  @ApiOkResponse({ description: 'Active company bank accounts.', type: BankDepositBankResponseDto, isArray: true })
  banks(@CurrentUser() user: AuthUser) {
    return this.deposits.banks(user);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get bank deposit approval history' })
  @ApiOkResponse({ type: SalesApprovalHistoryResponseDto })
  approvalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.deposits.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get bank deposit audit trail' })
  @ApiOkResponse({ type: SalesAuditTrailResponseDto })
  auditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.deposits.getAuditTrail(user, id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a bank deposit' })
  @ApiParam({ name: 'id', description: 'Bank deposit ID.' })
  @ApiOkResponse({ description: 'Bank deposit with source receipts.', type: BankDepositResponseDto })
  one(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.deposits.one(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a draft bank deposit' })
  @ApiCreatedResponse({ description: 'Draft bank deposit created and source receipts reserved.', type: BankDepositResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBankDepositDto) {
    return this.deposits.create(user, dto);
  }

  @Patch(':id/post')
  @ApiOperation({ summary: 'Submit a draft bank deposit for approval, or post when no approval rule applies' })
  @ApiParam({ name: 'id', description: 'Bank deposit ID.' })
  @ApiOkResponse({ description: 'Submitted or posted bank deposit with a balanced pending or posted bank transfer journal.', type: BankDepositResponseDto })
  post(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.deposits.post(user, id);
  }

  @Patch(':id/attachments')
  @ApiOperation({ summary: 'Update attachments on a draft bank deposit' })
  @ApiOkResponse({ type: BankDepositResponseDto })
  attachments(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateBankDepositAttachmentsDto) {
    return this.deposits.updateAttachments(user, id, dto.attachments);
  }

  @Patch(':id/cancel')
  @ApiOperation({ summary: 'Cancel a draft bank deposit' })
  @ApiParam({ name: 'id', description: 'Bank deposit ID.' })
  @ApiOkResponse({ description: 'Cancelled bank deposit; its source receipts are released.', type: BankDepositResponseDto })
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.deposits.cancel(user, id);
  }
}
