import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { SalesApprovalHistoryResponseDto, SalesAuditTrailResponseDto } from '../dto/sales-transaction-history-response.dto';
import { SaveServiceQuotationDto } from './dto/save-service-quotation.dto';
import {
  SaveServiceQuotationResponseDto,
  ServiceQuotationContainerResponseDto,
  ServiceQuotationListResponseDto,
  ServiceQuotationMessageResponseDto,
} from './dto/service-quotation-response.dto';
import { ServiceQuotationService } from './service-quotation.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Service Quotation')
@Controller({ path: 'sales/service-quotation', version: '1' })
export class ServiceQuotationController {
  constructor(private readonly serviceQuotation: ServiceQuotationService) {}

  @Get()
  @ApiOperation({ summary: 'List service quotations for the active company' })
  @ApiOkResponse({ description: 'Service quotations retrieved.', type: ServiceQuotationListResponseDto })
  findAll(@CurrentUser() user: AuthUser) {
    return this.serviceQuotation.findAll(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a service quotation by ID' })
  @ApiOkResponse({ description: 'Service quotation retrieved.', type: ServiceQuotationContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.serviceQuotation.findOne(user, id);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get service quotation approval history' })
  @ApiOkResponse({ description: 'Service quotation approval history retrieved.', type: SalesApprovalHistoryResponseDto })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.serviceQuotation.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get service quotation audit trail' })
  @ApiOkResponse({ description: 'Service quotation audit trail retrieved.', type: SalesAuditTrailResponseDto })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.serviceQuotation.getAuditTrail(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a service quotation and submit it to configured approval rules' })
  @ApiCreatedResponse({ description: 'Service quotation created.', type: SaveServiceQuotationResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveServiceQuotationDto) {
    return this.serviceQuotation.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a service quotation and resubmit it to configured approval rules' })
  @ApiOkResponse({ description: 'Service quotation updated.', type: SaveServiceQuotationResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveServiceQuotationDto) {
    return this.serviceQuotation.update(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a draft or disapproved service quotation' })
  @ApiOkResponse({ description: 'Service quotation deleted.', type: ServiceQuotationMessageResponseDto })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.serviceQuotation.remove(user, id);
  }
}
