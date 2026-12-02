import { Body, Controller, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../../core/auth/guards/jwt-auth.guard';
import { SalesInvoiceSettingsService } from './sales-invoice-settings.service';
import { SaveSalesInvoiceSettingsResponseDto } from './dto/sales-invoice-settings-response.dto';
import { SaveSalesInvoiceSettingsDto } from './dto/save-sales-invoice-settings.dto';

/**
 * Sales Invoice Settings, owned by the Sales Invoice module and served under the shared
 * Module Settings path. The operation ID matches the former Module Settings endpoint.
 */
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Module Settings')
@Controller({ path: 'system-administration/module-settings/sales-invoice', version: '1' })
export class SalesInvoiceSettingsController {
  constructor(private readonly service: SalesInvoiceSettingsService) {}

  @Put()
  @ApiOperation({
    operationId: 'ModuleSettingsController_saveSalesInvoice_v1',
    summary: 'Save Sales Invoice module settings',
    description: 'Saves the company default or a branch override when branchUnitId is provided.',
  })
  @ApiOkResponse({ description: 'Sales Invoice module settings saved.', type: SaveSalesInvoiceSettingsResponseDto })
  saveSalesInvoice(@CurrentUser() user: AuthUser, @Body() dto: SaveSalesInvoiceSettingsDto) {
    return this.service.saveSalesInvoiceSettings(user, dto);
  }
}
