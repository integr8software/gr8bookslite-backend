import { Body, Controller, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../../core/auth/guards/jwt-auth.guard';
import { PurchaseRequestSettingsService } from './purchase-request-settings.service';
import { SavePurchaseRequestSettingsResponseDto } from './dto/purchase-request-settings-response.dto';
import { SavePurchaseRequestSettingsDto } from './dto/save-purchase-request-settings.dto';

/**
 * Purchase Request Settings, owned by the Purchase Request module and served under the shared
 * Module Settings path. The operation ID matches the former Module Settings endpoint.
 */
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Module Settings')
@Controller({ path: 'system-administration/module-settings/purchase-request', version: '1' })
export class PurchaseRequestSettingsController {
  constructor(private readonly service: PurchaseRequestSettingsService) {}

  @Put()
  @ApiOperation({
    operationId: 'ModuleSettingsController_savePurchaseRequest_v1',
    summary: 'Save Purchase Request module settings',
    description: 'Saves the company default or a branch override when branchUnitId is provided.',
  })
  @ApiOkResponse({ description: 'Purchase Request module settings saved.', type: SavePurchaseRequestSettingsResponseDto })
  savePurchaseRequest(@CurrentUser() user: AuthUser, @Body() dto: SavePurchaseRequestSettingsDto) {
    return this.service.savePurchaseRequestSettings(user, dto);
  }
}
