import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../../core/auth/guards/jwt-auth.guard';
import { CashVoucherSettingsService } from './cash-voucher-settings.service';
import { CashVoucherSettingsResponseDto, SaveCashVoucherSettingsResponseDto } from './dto/cash-voucher-settings-response.dto';
import { SaveCashVoucherSettingsDto } from './dto/save-cash-voucher-settings.dto';

/** Cash Voucher Settings, owned by the Cash Voucher module. Every endpoint requires `CV_SETTINGS:update`. */
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Module Settings')
@Controller({ path: 'system-administration/module-settings/cash-voucher', version: '1' })
export class CashVoucherSettingsController {
  constructor(private readonly service: CashVoucherSettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Get Cash Voucher settings' })
  @ApiOkResponse({ type: CashVoucherSettingsResponseDto })
  getSettings(@CurrentUser() user: AuthUser) {
    return this.service.getSettings(user);
  }

  @Put()
  @ApiOperation({ summary: 'Save Cash Voucher settings' })
  @ApiOkResponse({ type: SaveCashVoucherSettingsResponseDto })
  saveSettings(@CurrentUser() user: AuthUser, @Body() dto: SaveCashVoucherSettingsDto) {
    return this.service.saveSettings(user, dto);
  }
}
