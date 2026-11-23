import { Body, Controller, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { ModuleSettingsService } from './module-settings.service';
import { SaveCashAdvanceSettingsDto } from './save-cash-advance-settings.dto';
import { SaveEmployeeCashAdvanceLimitDto } from './save-employee-cash-advance-limit.dto';
import { SaveSalesInvoiceSettingsDto } from './save-sales-invoice-settings.dto';
import { SavePurchaseRequestSettingsDto } from './save-purchase-request-settings.dto';
import {
  EmployeeCashAdvanceLimitListResponseDto,
  ModuleSettingsResponseDto,
  SaveCashAdvanceSettingsResponseDto,
  SaveEmployeeCashAdvanceLimitResponseDto,
  SaveSalesInvoiceSettingsResponseDto,
  SavePurchaseRequestSettingsResponseDto,
} from './module-settings-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Module Settings')
@Controller({ path: 'system-administration/module-settings', version: '1' })
export class ModuleSettingsController {
  constructor(private readonly service: ModuleSettingsService) {}

  @Get()
  @ApiOperation({
    summary: 'Get module settings',
    description: 'Returns the company default settings or the selected branch override when one exists.',
  })
  @ApiQuery({ name: 'branchUnitId', required: false, type: Number, description: 'Branch to read; omit for the company default.' })
  @ApiOkResponse({ description: 'Module settings retrieved.', type: ModuleSettingsResponseDto })
  list(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId?: string) {
    return this.service.list(user, branchUnitId);
  }

  @Put('cash-advance')
  @ApiOperation({
    summary: 'Save Cash Advance module settings',
    description: 'Saves the company default or a branch override when branchUnitId is provided.',
  })
  @ApiOkResponse({ description: 'Cash Advance module settings saved.', type: SaveCashAdvanceSettingsResponseDto })
  saveCashAdvance(@CurrentUser() user: AuthUser, @Body() dto: SaveCashAdvanceSettingsDto) {
    return this.service.saveCashAdvanceSettings(user, dto);
  }

  @Put('sales-invoice')
  @ApiOperation({
    summary: 'Save Sales Invoice module settings',
    description: 'Saves the company default or a branch override when branchUnitId is provided.',
  })
  @ApiOkResponse({ description: 'Sales Invoice module settings saved.', type: SaveSalesInvoiceSettingsResponseDto })
  saveSalesInvoice(@CurrentUser() user: AuthUser, @Body() dto: SaveSalesInvoiceSettingsDto) {
    return this.service.saveSalesInvoiceSettings(user, dto);
  @Put('purchase-request')
  @ApiOperation({
    summary: 'Save Purchase Request module settings',
    description: 'Saves the company default or a branch override when branchUnitId is provided.',
  })
  @ApiOkResponse({ description: 'Purchase Request module settings saved.', type: SavePurchaseRequestSettingsResponseDto })
  savePurchaseRequest(@CurrentUser() user: AuthUser, @Body() dto: SavePurchaseRequestSettingsDto) {
    return this.service.savePurchaseRequestSettings(user, dto);
  }

  @Get('cash-advance/employee-limits')
  @ApiOperation({
    summary: 'List employee Cash Advance limits',
    description: 'Returns active company employees with their Cash Advance limit, sorted by name.',
  })
  @ApiOkResponse({ description: 'Employee Cash Advance limits retrieved.', type: EmployeeCashAdvanceLimitListResponseDto })
  listEmployeeLimits(@CurrentUser() user: AuthUser) {
    return this.service.listEmployeeLimits(user);
  }

  @Put('cash-advance/employee-limits/:id')
  @ApiOperation({
    summary: 'Save an employee Cash Advance limit',
    description: 'Sets or clears (null) the Cash Advance limit of a company employee. Requires Module Settings update permission.',
  })
  @ApiParam({ name: 'id', description: 'Employee party ID.' })
  @ApiOkResponse({ description: 'Employee Cash Advance limit saved.', type: SaveEmployeeCashAdvanceLimitResponseDto })
  saveEmployeeLimit(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveEmployeeCashAdvanceLimitDto) {
    return this.service.saveEmployeeLimit(user, id, dto.limit);
  }
}
