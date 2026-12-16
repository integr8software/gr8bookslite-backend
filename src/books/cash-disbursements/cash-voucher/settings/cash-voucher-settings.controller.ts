import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../../core/auth/guards/jwt-auth.guard';
import { CashVoucherSettingsService } from './cash-voucher-settings.service';
import {
  AccountDefaultsResponseDto,
  AccountDefaultsSaveResponseDto,
  UpdateAccountDefaultsDto,
} from '../../../financial-setup/account-defaults/dto/account-defaults.dto';

/** Cash Voucher Settings, owned by the Cash Voucher module. Every endpoint requires `CV_SETTINGS:update`. */
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Module Settings')
@Controller({ path: 'system-administration/module-settings/cash-voucher', version: '1' })
export class CashVoucherSettingsController {
  constructor(private readonly service: CashVoucherSettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Get Cash Voucher settings' })
  @ApiOkResponse({ type: AccountDefaultsResponseDto })
  getSettings(@CurrentUser() user: AuthUser) {
    return this.service.getSettings(user);
  }

  @Put()
  @ApiOperation({ summary: 'Save Cash Voucher settings' })
  @ApiOkResponse({ type: AccountDefaultsSaveResponseDto })
  saveSettings(@CurrentUser() user: AuthUser, @Body() dto: UpdateAccountDefaultsDto) {
    return this.service.saveSettings(user, dto);
  }
}
