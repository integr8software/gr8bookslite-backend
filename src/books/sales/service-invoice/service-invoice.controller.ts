import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateServiceInvoiceDto } from './dto/create-service-invoice.dto';
import { GetServiceInvoiceListQueryDto } from './dto/get-service-invoice-list-query.dto';
import {
  SaveServiceInvoiceResponseDto,
  ServiceInvoiceContainerResponseDto,
  ServiceInvoiceListResponseDto,
  ServiceInvoiceNumberSuggestionResponseDto,
} from './dto/service-invoice-response.dto';
import { UpdateServiceInvoiceStatusDto } from './dto/update-service-invoice-status.dto';
import { UpdateServiceInvoiceDto } from './dto/update-service-invoice.dto';
import { ServiceInvoiceService } from './service-invoice.service';
import { SalesApprovalHistoryResponseDto, SalesAuditTrailResponseDto } from '../dto/sales-transaction-history-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Service Invoice')
@Controller({
  path: 'sales/service-invoice',
  version: '1',
})
export class ServiceInvoiceController {
  constructor(private readonly serviceInvoiceService: ServiceInvoiceService) {}

  @Get()
  @ApiOperation({ summary: 'List service invoices' })
  @ApiOkResponse({ description: 'Service invoices retrieved.', type: ServiceInvoiceListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetServiceInvoiceListQueryDto) {
    return this.serviceInvoiceService.findAll(user, query);
  }

  @Get('transaction-number')
  @ApiOperation({ summary: 'Suggest a service invoice transaction number' })
  @ApiOkResponse({ description: 'Service invoice transaction number retrieved.', type: ServiceInvoiceNumberSuggestionResponseDto })
  suggestTransactionNumber(@CurrentUser() user: AuthUser, @Query() query: GetServiceInvoiceListQueryDto) {
    return this.serviceInvoiceService.suggestTransactionNumber(user, query.branchUnitId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a service invoice by ID' })
  @ApiOkResponse({ description: 'Service invoice retrieved.', type: ServiceInvoiceContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: GetServiceInvoiceListQueryDto) {
    return this.serviceInvoiceService.findOne(user, id, query.branchUnitId);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get service invoice approval history' })
  @ApiOkResponse({ description: 'Service invoice approval history retrieved.', type: SalesApprovalHistoryResponseDto })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.serviceInvoiceService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get service invoice audit trail' })
  @ApiOkResponse({ description: 'Service invoice audit trail retrieved.', type: SalesAuditTrailResponseDto })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.serviceInvoiceService.getAuditTrail(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a service invoice' })
  @ApiCreatedResponse({ description: 'Service invoice created.', type: SaveServiceInvoiceResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateServiceInvoiceDto) {
    return this.serviceInvoiceService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a service invoice' })
  @ApiOkResponse({ description: 'Service invoice updated.', type: SaveServiceInvoiceResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateServiceInvoiceDto) {
    return this.serviceInvoiceService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update a service invoice status' })
  @ApiOkResponse({ description: 'Service invoice status updated.', type: SaveServiceInvoiceResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateServiceInvoiceStatusDto) {
    return this.serviceInvoiceService.updateStatus(user, id, dto);
  }
}
