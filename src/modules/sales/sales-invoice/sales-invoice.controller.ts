import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { SaveSalesInvoiceDto } from './dto/save-sales-invoice.dto';
import { SalesInvoiceService } from './sales-invoice.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Sales Invoice')
@Controller({ path: 'sales/sales-invoice', version: '1' })
export class SalesInvoiceController {
  constructor(private readonly salesInvoiceService: SalesInvoiceService) {}

  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.salesInvoiceService.findAll(user);
  }

  @Get(':id')
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesInvoiceService.findOne(user, id);
  }

  @Get(':id/approval-history')
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesInvoiceService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesInvoiceService.getAuditTrail(user, id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveSalesInvoiceDto) {
    return this.salesInvoiceService.create(user, dto);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveSalesInvoiceDto) {
    return this.salesInvoiceService.update(user, id, dto);
  }

  @Patch(':id/status')
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body('status') status: string) {
    return this.salesInvoiceService.updateStatus(user, id, status);
  }
}
