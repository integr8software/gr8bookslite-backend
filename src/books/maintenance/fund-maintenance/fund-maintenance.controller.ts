import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import {
  CreateFundMaintenanceDto,
  GetFundMaintenanceListQueryDto,
  GetFundMaintenanceOptionsQueryDto,
  UpdateFundMaintenanceDto,
  UpdateFundMaintenanceStatusDto,
} from './dto/fund-maintenance.dto';
import {
  FundMaintenanceContainerResponseDto,
  FundMaintenanceListResponseDto,
  FundMaintenanceOptionsResponseDto,
  SaveFundMaintenanceResponseDto,
} from './dto/fund-maintenance-response.dto';
import { FundMaintenanceService } from './fund-maintenance.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Fund Maintenance')
@Controller({
  path: 'maintenance/fund-maintenance',
  version: '1',
})
export class FundMaintenanceController {
  constructor(private readonly fundService: FundMaintenanceService) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of petty cash and revolving funds' })
  @ApiOkResponse({ type: FundMaintenanceListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetFundMaintenanceListQueryDto) {
    return this.fundService.findAll(user, query);
  }

  @Get('options')
  @ApiOperation({ summary: 'Get selectable funds (active by default)' })
  @ApiOkResponse({ type: FundMaintenanceOptionsResponseDto })
  findOptions(@CurrentUser() user: AuthUser, @Query() query: GetFundMaintenanceOptionsQueryDto) {
    return this.fundService.findOptions(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get fund details by ID' })
  @ApiOkResponse({ type: FundMaintenanceContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.fundService.findOne(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get fund audit trail' })
  @ApiQuery({ name: 'all', required: false, type: Boolean })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.fundService.getAuditTrail(user, id, all === 'true');
  }

  @Post()
  @ApiOperation({ summary: 'Create a fund (starts as Pending Funding)' })
  @ApiCreatedResponse({ type: SaveFundMaintenanceResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateFundMaintenanceDto) {
    return this.fundService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a fund; custodian, responsibility center, currency and branch are fixed once funded' })
  @ApiOkResponse({ type: SaveFundMaintenanceResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateFundMaintenanceDto) {
    return this.fundService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Suspend an active fund or reactivate a suspended fund' })
  @ApiOkResponse({ type: SaveFundMaintenanceResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateFundMaintenanceStatusDto) {
    return this.fundService.updateStatus(user, id, dto);
  }
}
