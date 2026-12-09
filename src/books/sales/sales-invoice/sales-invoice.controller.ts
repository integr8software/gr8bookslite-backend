import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { SaveSalesInvoiceDto } from './dto/save-sales-invoice.dto';
import { VoidSalesInvoiceDto } from './dto/void-sales-invoice.dto';
import { SalesInvoiceNumberRegisterQueryDto, SalesInvoiceNumberRegisterResponseDto } from './dto/sales-invoice-number-register.dto';
import {
  SalesInvoiceAuditTrailResponseDto,
  SalesInvoiceContainerResponseDto,
  SalesInvoiceHistoryResponseDto,
  SalesInvoiceListResponseDto,
  SaveSalesInvoiceResponseDto,
} from './dto/sales-invoice-response.dto';
import { SalesInvoiceService } from './sales-invoice.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Sales Invoice')
@Controller({ path: 'sales/sales-invoice', version: '1' })
export class SalesInvoiceController {
  constructor(private readonly salesInvoiceService: SalesInvoiceService) {}

  @Get()
  @ApiOperation({ summary: 'List sales invoices for the active company' })
  @ApiOkResponse({ description: 'Sales invoices retrieved.', type: SalesInvoiceListResponseDto })
  findAll(@CurrentUser() user: AuthUser) {
    return this.salesInvoiceService.findAll(user);
  }

  @Get('number-register')
  @ApiOperation({ summary: 'List issued and voided SI numbers for a branch, with gaps in the series' })
  @ApiOkResponse({ description: 'SI number register retrieved.', type: SalesInvoiceNumberRegisterResponseDto })
  getNumberRegister(@CurrentUser() user: AuthUser, @Query() query: SalesInvoiceNumberRegisterQueryDto) {
    return this.salesInvoiceService.getNumberRegister(user, query.branchUnitId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a sales invoice by ID' })
  @ApiOkResponse({ description: 'Sales invoice retrieved.', type: SalesInvoiceContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesInvoiceService.findOne(user, id);
  }

  @Get(':id/receipt-balance')
  @ApiOperation({ summary: 'Get the unpaid balance Official, Acknowledgement and Provisional Receipts can still collect on a sales invoice' })
  @ApiOkResponse({ description: 'Sales invoice receipt balance retrieved.' })
  getReceiptBalance(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesInvoiceService.getReceiptBalance(user, id);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get sales invoice approval history' })
  @ApiOkResponse({ description: 'Sales invoice approval history retrieved.', type: SalesInvoiceHistoryResponseDto })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesInvoiceService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get sales invoice audit trail' })
  @ApiOkResponse({ description: 'Sales invoice audit trail retrieved.', type: SalesInvoiceAuditTrailResponseDto })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesInvoiceService.getAuditTrail(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a sales invoice' })
  @ApiCreatedResponse({ description: 'Sales invoice created.', type: SaveSalesInvoiceResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveSalesInvoiceDto) {
    return this.salesInvoiceService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a sales invoice' })
  @ApiOkResponse({ description: 'Sales invoice updated.', type: SaveSalesInvoiceResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveSalesInvoiceDto) {
    return this.salesInvoiceService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update a sales invoice status' })
  @ApiOkResponse({ description: 'Sales invoice status updated.', type: SaveSalesInvoiceResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body('status') status: string) {
    return this.salesInvoiceService.updateStatus(user, id, status);
  }

  @Patch(':id/void')
  @ApiOperation({ summary: 'Void an issued sales invoice with a reason' })
  @ApiOkResponse({ description: 'Sales invoice voided.', type: SaveSalesInvoiceResponseDto })
  voidInvoice(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: VoidSalesInvoiceDto) {
    return this.salesInvoiceService.voidInvoice(user, id, dto.reason);
  }
}
