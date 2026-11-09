import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { ModuleSettingsService } from './module-settings.service';
import { SaveCashAdvanceSettingsDto } from './save-cash-advance-settings.dto';
import { ModuleSettingsResponseDto, SaveCashAdvanceSettingsResponseDto } from './module-settings-response.dto';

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
}
