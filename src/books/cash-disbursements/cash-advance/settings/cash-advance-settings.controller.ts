import { Body, Controller, Delete, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../../core/auth/guards/jwt-auth.guard';
import { CashAdvanceSettingsService } from './cash-advance-settings.service';
import {
  CashAdvanceSettingsLayersResponseDto,
  EmployeeCashAdvanceLimitListResponseDto,
  SaveCashAdvanceSettingsResponseDto,
  SaveEmployeeCashAdvanceLimitResponseDto,
} from './dto/cash-advance-settings-response.dto';
import { SaveCashAdvanceSettingsDto } from './dto/save-cash-advance-settings.dto';
import { SaveEmployeeCashAdvanceLimitDto } from './dto/save-employee-cash-advance-limit.dto';

/**
 * Cash Advance Settings, owned by the Cash Advance module. Paths and operation IDs are kept
 * from the former Module Settings controller so generated clients do not change. Every
 * endpoint requires `CA_SETTINGS:update` (Admin and Super Admin keep their bypass).
 */
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Module Settings')
@Controller({ path: 'system-administration/module-settings/cash-advance', version: '1' })
export class CashAdvanceSettingsController {
  constructor(private readonly service: CashAdvanceSettingsService) {}

  @Get()
  @ApiOperation({
    operationId: 'ModuleSettingsController_getCashAdvance_v1',
    summary: 'Get Cash Advance settings with their sources',
    description: 'Returns effective values, system defaults, company values and the source of each value for the company default or a branch.',
  })
  @ApiQuery({ name: 'branchUnitId', required: false, type: Number, description: 'Branch to read; omit for the company default.' })
  @ApiOkResponse({ description: 'Cash Advance settings retrieved.', type: CashAdvanceSettingsLayersResponseDto })
  getCashAdvance(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId?: string) {
    return this.service.getLayers(user, branchUnitId);
  }

  @Put()
  @ApiOperation({
    operationId: 'ModuleSettingsController_saveCashAdvance_v1',
    summary: 'Save Cash Advance module settings',
    description: 'Saves the company default, or a branch override when branchUnitId is provided. Omitted fields keep their current value.',
  })
  @ApiOkResponse({ description: 'Cash Advance module settings saved.', type: SaveCashAdvanceSettingsResponseDto })
  saveCashAdvance(@CurrentUser() user: AuthUser, @Body() dto: SaveCashAdvanceSettingsDto) {
    return this.service.saveCashAdvanceSettings(user, dto);
  }

  @Delete('branch-overrides/:branchUnitId')
  @ApiOperation({
    operationId: 'ModuleSettingsController_resetCashAdvanceBranch_v1',
    summary: 'Reset Cash Advance branch settings',
    description: 'Removes the branch override so the branch inherits every company value.',
  })
  @ApiParam({ name: 'branchUnitId', description: 'Branch to reset.' })
  @ApiOkResponse({ description: 'Cash Advance branch settings reset.', type: SaveCashAdvanceSettingsResponseDto })
  resetCashAdvanceBranch(@CurrentUser() user: AuthUser, @Param('branchUnitId') branchUnitId: string) {
    return this.service.resetBranchOverrides(user, branchUnitId);
  }

  @Get('employee-limits')
  @ApiOperation({
    operationId: 'ModuleSettingsController_listEmployeeLimits_v1',
    summary: 'List employee Cash Advance limits',
    description: 'Returns active company employees with their Cash Advance limit, sorted by name.',
  })
  @ApiOkResponse({ description: 'Employee Cash Advance limits retrieved.', type: EmployeeCashAdvanceLimitListResponseDto })
  listEmployeeLimits(@CurrentUser() user: AuthUser) {
    return this.service.listEmployeeLimits(user);
  }

  @Put('employee-limits/:id')
  @ApiOperation({
    operationId: 'ModuleSettingsController_saveEmployeeLimit_v1',
    summary: 'Save an employee Cash Advance limit',
    description: 'Sets or clears (null) the Cash Advance limit of a company employee. Requires Cash Advance Settings permission.',
  })
  @ApiParam({ name: 'id', description: 'Employee party ID.' })
  @ApiOkResponse({ description: 'Employee Cash Advance limit saved.', type: SaveEmployeeCashAdvanceLimitResponseDto })
  saveEmployeeLimit(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveEmployeeCashAdvanceLimitDto) {
    return this.service.saveEmployeeLimit(user, id, dto.limit);
  }
}
