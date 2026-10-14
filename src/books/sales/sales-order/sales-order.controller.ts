import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { SaveSalesOrderDto } from './dto/save-sales-order.dto';
import { SalesOrderService } from './sales-order.service';
import { SalesApprovalHistoryResponseDto, SalesAuditTrailResponseDto } from '../dto/sales-transaction-history-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Sales Order')
@Controller({ path: 'sales/sales-order', version: '1' })
export class SalesOrderController {
  constructor(private readonly salesOrderService: SalesOrderService) {}

  @Get()
  @ApiOperation({ summary: 'List sales orders for the active company' })
  @ApiOkResponse({ description: 'Sales orders retrieved.' })
  findAll(@CurrentUser() user: AuthUser) {
    return this.salesOrderService.findAll(user);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get sales order approval history' })
  @ApiOkResponse({ description: 'Sales order approval history retrieved.', type: SalesApprovalHistoryResponseDto })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesOrderService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get sales order audit trail' })
  @ApiOkResponse({ description: 'Sales order audit trail retrieved.', type: SalesAuditTrailResponseDto })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesOrderService.getAuditTrail(user, id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a sales order by ID' })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesOrderService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a sales order' })
  @ApiCreatedResponse({ description: 'Sales order created.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveSalesOrderDto) {
    return this.salesOrderService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a sales order' })
  @ApiOkResponse({ description: 'Sales order updated.' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveSalesOrderDto) {
    return this.salesOrderService.update(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a sales order' })
  @ApiOkResponse({ description: 'Sales order deleted.' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.salesOrderService.remove(user, id);
  }
}
