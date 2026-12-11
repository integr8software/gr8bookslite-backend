import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CashVoucherService } from './cash-voucher.service';
import { CashVoucherCashReleaseDto, SetCashVoucherCashReleaseDto } from './dto/cash-voucher-cash-release.dto';
import { CashVoucherDefaultAccountsResponseDto } from './dto/cash-voucher-default-accounts-response.dto';
import { CashVoucherListResponseDto, CashVoucherSingleResponseDto } from './dto/cash-voucher-response.dto';
import { CreateCashVoucherDto } from './dto/create-cash-voucher.dto';
import { GetCashVoucherListQueryDto } from './dto/get-cash-voucher-list-query.dto';
import { UpdateCashVoucherStatusDto } from './dto/update-cash-voucher-status.dto';
import { UpdateCashVoucherDto } from './dto/update-cash-voucher.dto';
import { CashVoucherCashReleaseService } from './services/cash-voucher-cash-release.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Cash Voucher')
@Controller({
  path: 'cash-disbursements/cash-voucher',
  version: '1',
})
export class CashVoucherController {
  constructor(
    private readonly cashVoucherService: CashVoucherService,
    private readonly cashRelease: CashVoucherCashReleaseService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of cash voucher records' })
  @ApiOkResponse({ type: CashVoucherListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetCashVoucherListQueryDto) {
    return this.cashVoucherService.findAll(user, query);
  }

  @Get('default-accounts')
  @ApiOperation({ summary: 'Get default accounts for cash voucher (Cash on Hand)' })
  @ApiOkResponse({ type: CashVoucherDefaultAccountsResponseDto })
  getDefaultAccounts(@CurrentUser() user: AuthUser) {
    return this.cashVoucherService.getDefaultAccounts(user);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get approval history for a cash voucher' })
  @ApiOkResponse({ description: 'Cash voucher approval history retrieved.' })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.cashVoucherService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get audit trail for a cash voucher' })
  @ApiOkResponse({ description: 'Cash voucher audit trail retrieved.' })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.cashVoucherService.getAuditTrail(user, id, all === 'true');
  }

  @Get(':id/cash-release')
  @ApiOperation({ summary: 'Get the cash release of a cash voucher' })
  @ApiOkResponse({ type: CashVoucherCashReleaseDto })
  getCashRelease(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.cashRelease.get(user, id);
  }

  @Patch(':id/cash-release')
  @ApiOperation({ summary: 'Release, correct or undo the cash release of a posted cash voucher. No journal entry is created.' })
  @ApiOkResponse({ type: CashVoucherCashReleaseDto })
  setCashRelease(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SetCashVoucherCashReleaseDto) {
    return this.cashRelease.setRelease(user, id, dto);
  }

  @Post(':id/view')
  @ApiOperation({ summary: 'Record a cash voucher view' })
  @ApiOkResponse({ description: 'Cash voucher view recorded.' })
  recordView(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('mode') mode?: string) {
    return this.cashVoucherService.recordView(user, id, mode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get single cash voucher details by ID' })
  @ApiOkResponse({ type: CashVoucherSingleResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: GetCashVoucherListQueryDto) {
    return this.cashVoucherService.findOne(user, id, query.branchUnitId);
  }

  @Post()
  @ApiOperation({ summary: 'Create new cash voucher record' })
  @ApiCreatedResponse({ type: CashVoucherSingleResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCashVoucherDto) {
    return this.cashVoucherService.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update existing cash voucher record' })
  @ApiOkResponse({ type: CashVoucherSingleResponseDto })
  updatePut(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCashVoucherDto) {
    return this.cashVoucherService.update(user, id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Patch existing cash voucher record' })
  @ApiOkResponse({ type: CashVoucherSingleResponseDto })
  updatePatch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCashVoucherDto) {
    return this.cashVoucherService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update cash voucher status' })
  @ApiOkResponse({ type: CashVoucherSingleResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCashVoucherStatusDto) {
    return this.cashVoucherService.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Cancel/soft-delete cash voucher record' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      properties: {
        message: { type: 'string', example: 'Cash Voucher record cancelled successfully.' },
      },
    },
  })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.cashVoucherService.remove(user, id);
  }
}
