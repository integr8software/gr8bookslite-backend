import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DefaultAccountTemplateType } from '#gr8neo/prisma/books';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateChartAccountDto } from '../chart-of-accounts/dto/create-chart-account.dto';
import {
  DisbursementTypeAccountOptionsResponseDto,
  DisbursementTypeContainerResponseDto,
  DisbursementTypeExpenseParentOptionsResponseDto,
  DisbursementTypeListResponseDto,
  DisbursementTypeOptionsResponseDto,
  SaveDisbursementTypeExpenseSubAccountResponseDto,
  SaveDisbursementTypeResponseDto,
} from './dto/disbursement-type-response.dto';
import { CreateDisbursementTypeDto } from './dto/create-disbursement-type.dto';
import { DisbursementTypeOptionQueryDto } from './dto/disbursement-type-option-query.dto';
import { GetDisbursementTypeDto } from './dto/get-disbursement-type.dto';
import { UpdateStatusDisbursementTypeDto } from './dto/update-status-disbursement-type.dto';
import { UpdateDisbursementTypeDto } from './dto/update-disbursement-type.dto';
import { DisbursementTypeLookupService } from './lookups/disbursement-type-lookup.service';
import { DisbursementTypeModuleCode, DisbursementTypeService } from './disbursement-type.service';

const DisbursementTypeContext = {
  moduleCode: DisbursementTypeModuleCode,
  type: DefaultAccountTemplateType.EXPENSE,
  label: 'disbursement types',
};

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Disbursement Type Maintenance')
@Controller({
  path: 'maintenance/financial-management/disbursement-types',
  version: '1',
})
export class DisbursementTypeController {
  constructor(
    private readonly disbursementTypeService: DisbursementTypeService,
    private readonly disbursementTypeLookupService: DisbursementTypeLookupService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of disbursement type records' })
  @ApiOkResponse({ type: DisbursementTypeListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetDisbursementTypeDto) {
    return this.disbursementTypeService.findAll(user, query, DisbursementTypeContext);
  }

  @Get('options')
  @ApiOperation({ summary: 'Get disbursement type options' })
  @ApiOkResponse({ type: DisbursementTypeOptionsResponseDto })
  findOptions(@CurrentUser() user: AuthUser, @Query() query: DisbursementTypeOptionQueryDto) {
    return this.disbursementTypeLookupService.findExpenseOptionsForCompanyUser(user, query);
  }

  @Get('expense-parent-options')
  @ApiOperation({ summary: 'Get disbursement type expense parent account options' })
  @ApiOkResponse({ type: DisbursementTypeExpenseParentOptionsResponseDto })
  findExpenseParentOptions(@CurrentUser() user: AuthUser) {
    return this.disbursementTypeLookupService.findExpenseParentOptionsForCompanyUser(user, DisbursementTypeContext);
  }

  @Get('account-options')
  @ApiOperation({ summary: 'Get disbursement type expense account options' })
  @ApiOkResponse({ type: DisbursementTypeAccountOptionsResponseDto })
  findAccountOptions(@CurrentUser() user: AuthUser) {
    return this.disbursementTypeLookupService.findAccountOptionsForCompanyUser(user, DisbursementTypeContext);
  }

  @Post('expense-sub-accounts')
  @ApiOperation({ summary: 'Create a disbursement type expense sub-account' })
  @ApiCreatedResponse({ type: SaveDisbursementTypeExpenseSubAccountResponseDto })
  createExpenseSubAccount(@CurrentUser() user: AuthUser, @Body() dto: CreateChartAccountDto) {
    return this.disbursementTypeService.createExpenseSubAccount(user, dto, DisbursementTypeContext);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get disbursement type details by ID' })
  @ApiOkResponse({ type: DisbursementTypeContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.disbursementTypeService.findOne(user, id, DisbursementTypeContext);
  }

  @Post()
  @ApiOperation({ summary: 'Create a disbursement type record' })
  @ApiCreatedResponse({ type: SaveDisbursementTypeResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateDisbursementTypeDto) {
    return this.disbursementTypeService.create(user, dto, DisbursementTypeContext);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a disbursement type record' })
  @ApiOkResponse({ type: SaveDisbursementTypeResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateDisbursementTypeDto) {
    return this.disbursementTypeService.update(user, id, dto, DisbursementTypeContext);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update disbursement type status' })
  @ApiOkResponse({ type: SaveDisbursementTypeResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateStatusDisbursementTypeDto) {
    return this.disbursementTypeService.updateStatus(user, id, dto, DisbursementTypeContext);
  }
}
