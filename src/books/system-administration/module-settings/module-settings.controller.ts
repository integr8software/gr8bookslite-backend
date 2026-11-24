import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { ModuleSettingsService } from './module-settings.service';
import { ModuleSettingsResponseDto } from './module-settings-response.dto';

/**
 * Shared Module Settings: subscribed modules, branches, and each module's effective
 * settings for runtime use by transaction forms. Module-specific settings endpoints
 * (e.g. `cash-advance`) are served by the owning module under this same path.
 */
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Module Settings')
@Controller({ path: 'system-administration/module-settings', version: '1' })
export class ModuleSettingsController {
  constructor(private readonly service: ModuleSettingsService) {}

  @Get()
  @ApiOperation({
    summary: 'Get module settings',
    description: 'Returns subscribed modules, branches, and the effective module settings for the company default or the selected branch.',
  })
  @ApiQuery({ name: 'branchUnitId', required: false, type: Number, description: 'Branch to read; omit for the company default.' })
  @ApiOkResponse({ description: 'Module settings retrieved.', type: ModuleSettingsResponseDto })
  list(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId?: string) {
    return this.service.list(user, branchUnitId);
  }
}
