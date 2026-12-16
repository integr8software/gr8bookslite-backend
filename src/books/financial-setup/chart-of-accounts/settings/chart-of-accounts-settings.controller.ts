import { Body, Controller, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../../core/auth/guards/jwt-auth.guard';
import { ChartOfAccountsSettingsService } from './chart-of-accounts-settings.service';
import { SaveChartOfAccountsSettingsDto, SaveChartOfAccountsSettingsResponseDto } from './dto/chart-of-accounts-settings.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Module Settings')
@Controller({ path: 'system-administration/module-settings/chart-of-accounts', version: '1' })
export class ChartOfAccountsSettingsController {
  constructor(private readonly settings: ChartOfAccountsSettingsService) {}

  @Put()
  @ApiOperation({ summary: 'Save how Chart of Accounts codes are set' })
  @ApiOkResponse({ type: SaveChartOfAccountsSettingsResponseDto })
  save(@CurrentUser() user: AuthUser, @Body() dto: SaveChartOfAccountsSettingsDto) {
    return this.settings.save(user, dto);
  }
}
