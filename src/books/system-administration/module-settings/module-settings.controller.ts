import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { ModuleSettingsService } from './module-settings.service';
import { SaveCashAdvanceSettingsDto } from './save-cash-advance-settings.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Module Settings')
@Controller({ path: 'system-administration/module-settings', version: '1' })
export class ModuleSettingsController {
  constructor(private readonly service: ModuleSettingsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.service.list(user);
  }

  @Put('cash-advance')
  saveCashAdvance(@CurrentUser() user: AuthUser, @Body() dto: SaveCashAdvanceSettingsDto) {
    return this.service.saveCashAdvanceSettings(user, dto);
  }
}
