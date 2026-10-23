import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreditDebitMaintenanceService } from './credit-debit-maintenance.service';
import {
  CreditDebitMaintenanceContainerResponseDto,
  CreditDebitMaintenanceListResponseDto,
  CreditDebitMaintenanceStatusDto,
  SaveCreditDebitMaintenanceDto,
} from './dto/credit-debit-maintenance.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Credit & Debit Maintenance')
@Controller({ path: 'maintenance/financial-management/credit-debit-maintenance', version: '1' })
export class CreditDebitMaintenanceController {
  constructor(private readonly service: CreditDebitMaintenanceService) {}

  @Get()
  @ApiOperation({ summary: 'Get all credit and debit memo types' })
  @ApiOkResponse({ type: CreditDebitMaintenanceListResponseDto })
  findAll(@CurrentUser() user: AuthUser) {
    return this.service.findAll(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single credit or debit memo type by ID' })
  @ApiOkResponse({ type: CreditDebitMaintenanceContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new credit or debit memo type' })
  @ApiCreatedResponse({ type: CreditDebitMaintenanceContainerResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveCreditDebitMaintenanceDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a credit or debit memo type' })
  @ApiOkResponse({ type: CreditDebitMaintenanceContainerResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveCreditDebitMaintenanceDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update the status of a credit or debit memo type' })
  @ApiOkResponse({ type: CreditDebitMaintenanceContainerResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CreditDebitMaintenanceStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }
}
