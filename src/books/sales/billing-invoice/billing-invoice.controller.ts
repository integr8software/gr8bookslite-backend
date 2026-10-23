import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateBillingInvoiceDto } from './dto/create-billing-invoice.dto';
import { GetBillingInvoiceListQueryDto } from './dto/get-billing-invoice-list-query.dto';
import {
  SaveSalesBillingInvoiceResponseDto,
  BillingInvoiceContainerResponseDto,
  BillingInvoiceListResponseDto,
  BillingInvoiceNumberSuggestionResponseDto,
} from './dto/billing-invoice-response.dto';
import { UpdateBillingInvoiceStatusDto } from './dto/update-billing-invoice-status.dto';
import { UpdateBillingInvoiceDto } from './dto/update-billing-invoice.dto';
import { BillingInvoiceService } from './billing-invoice.service';
import { SalesApprovalHistoryResponseDto, SalesAuditTrailResponseDto } from '../dto/sales-transaction-history-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Billing Invoice')
@Controller({
  path: 'sales/billing-invoice',
  version: '1',
})
export class BillingInvoiceController {
  constructor(private readonly billingInvoiceService: BillingInvoiceService) {}

  @Get()
  @ApiOperation({ summary: 'List billing invoices' })
  @ApiOkResponse({ description: 'Billing invoices retrieved.', type: BillingInvoiceListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetBillingInvoiceListQueryDto) {
    return this.billingInvoiceService.findAll(user, query);
  }

  @Get('transaction-number')
  @ApiOperation({ summary: 'Suggest a billing invoice transaction number' })
  @ApiOkResponse({ description: 'Billing invoice transaction number retrieved.', type: BillingInvoiceNumberSuggestionResponseDto })
  suggestTransactionNumber(@CurrentUser() user: AuthUser, @Query() query: GetBillingInvoiceListQueryDto) {
    return this.billingInvoiceService.suggestTransactionNumber(user, query.branchUnitId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a billing invoice by ID' })
  @ApiOkResponse({ description: 'Billing invoice retrieved.', type: BillingInvoiceContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: GetBillingInvoiceListQueryDto) {
    return this.billingInvoiceService.findOne(user, id, query.branchUnitId);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get billing invoice approval history' })
  @ApiOkResponse({ description: 'Billing invoice approval history retrieved.', type: SalesApprovalHistoryResponseDto })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.billingInvoiceService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get billing invoice audit trail' })
  @ApiOkResponse({ description: 'Billing invoice audit trail retrieved.', type: SalesAuditTrailResponseDto })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.billingInvoiceService.getAuditTrail(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a billing invoice' })
  @ApiCreatedResponse({ description: 'Billing invoice created.', type: SaveSalesBillingInvoiceResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBillingInvoiceDto) {
    return this.billingInvoiceService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a billing invoice' })
  @ApiOkResponse({ description: 'Billing invoice updated.', type: SaveSalesBillingInvoiceResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateBillingInvoiceDto) {
    return this.billingInvoiceService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update a billing invoice status' })
  @ApiOkResponse({ description: 'Billing invoice status updated.', type: SaveSalesBillingInvoiceResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateBillingInvoiceStatusDto) {
    return this.billingInvoiceService.updateStatus(user, id, dto);
  }
}
