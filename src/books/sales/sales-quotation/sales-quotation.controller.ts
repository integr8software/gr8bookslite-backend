import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { SaveSalesQuotationDto } from './dto/save-sales-quotation.dto';
import { SalesQuotationService } from './sales-quotation.service';
import { SalesApprovalHistoryResponseDto, SalesAuditTrailResponseDto } from '../dto/sales-transaction-history-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Sales Quotation')
@Controller({ path: 'sales/sales-quotation', version: '1' })
export class SalesQuotationController {
  constructor(private readonly salesQuotationService: SalesQuotationService) {}

  @Get()
  @ApiOperation({ summary: 'List sales quotations for the active company' })
  @ApiOkResponse({ description: 'Sales quotations retrieved.' })
  findAll(@CurrentUser() user: AuthUser) {
    return this.salesQuotationService.findAll(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a sales quotation by ID' })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesQuotationService.findOne(user, id);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get sales quotation approval history' })
  @ApiOkResponse({ description: 'Sales quotation approval history retrieved.', type: SalesApprovalHistoryResponseDto })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesQuotationService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get sales quotation audit trail' })
  @ApiOkResponse({ description: 'Sales quotation audit trail retrieved.', type: SalesAuditTrailResponseDto })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesQuotationService.getAuditTrail(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a sales quotation' })
  @ApiCreatedResponse({ description: 'Sales quotation created.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveSalesQuotationDto) {
    return this.salesQuotationService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a sales quotation' })
  @ApiOkResponse({ description: 'Sales quotation updated.' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveSalesQuotationDto) {
    return this.salesQuotationService.update(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a sales quotation' })
  @ApiOkResponse({ description: 'Sales quotation deleted.' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesQuotationService.remove(user, id);
  }
}
