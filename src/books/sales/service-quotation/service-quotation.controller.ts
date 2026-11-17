import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { SaveServiceQuotationDto } from './dto/save-service-quotation.dto';
import { ServiceQuotationService } from './service-quotation.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Service Quotation')
@Controller({ path: 'sales/service-quotation', version: '1' })
export class ServiceQuotationController {
  constructor(private readonly serviceQuotation: ServiceQuotationService) {}

  @Get()
  @ApiOperation({ summary: 'List service quotations for the active company' })
  findAll(@CurrentUser() user: AuthUser) {
    return this.serviceQuotation.findAll(user);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.serviceQuotation.findOne(user, id);
  }

  @Get(':id/approval-history')
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.serviceQuotation.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.serviceQuotation.getAuditTrail(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a service quotation and submit it to configured approval rules' })
  @ApiCreatedResponse({ description: 'Service quotation created.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveServiceQuotationDto) {
    return this.serviceQuotation.create(user, dto);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveServiceQuotationDto) {
    return this.serviceQuotation.update(user, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.serviceQuotation.remove(user, id);
  }
}
