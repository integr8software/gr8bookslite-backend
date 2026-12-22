import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import {
  CreateFundsDto,
  FundCloseDto,
  FundTurnoverDto,
  GetFundHistoryQueryDto,
  GetFundsListQueryDto,
  GetFundsOptionsQueryDto,
  UpdateFundLimitStatusDto,
  UpdateFundsDto,
  UpdateFundsStatusDto,
} from './dto/funds.dto';
import {
  FundBalanceResponseDto,
  FundHistoryResponseDto,
  FundsContainerResponseDto,
  FundsListResponseDto,
  FundDefaultAccountsResponseDto,
  FundsOptionsResponseDto,
  SaveFundsResponseDto,
} from './dto/funds-response.dto';
import {
  FundOpeningCandidatesResponseDto,
  FundOpeningContainerResponseDto,
  SaveFundOpeningDto,
  SaveFundOpeningResponseDto,
  UpdateFundOpeningStatusDto,
} from './dto/fund-opening.dto';
import { FundsService } from './funds.service';
import { FundLimitService } from './services/fund-limit.service';
import { FundOpeningService } from './services/fund-opening.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Funds')
@Controller({
  path: 'financial-setup/funds',
  version: '1',
})
export class FundsController {
  constructor(
    private readonly fundService: FundsService,
    private readonly fundOpening: FundOpeningService,
    private readonly fundLimit: FundLimitService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of petty cash and revolving funds' })
  @ApiOkResponse({ type: FundsListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetFundsListQueryDto) {
    return this.fundService.findAll(user, query);
  }

  @Get('options')
  @ApiOperation({ summary: 'Get selectable funds (active by default)' })
  @ApiOkResponse({ type: FundsOptionsResponseDto })
  findOptions(@CurrentUser() user: AuthUser, @Query() query: GetFundsOptionsQueryDto) {
    return this.fundService.findOptions(user, query);
  }

  @Get('default-accounts')
  @ApiOperation({ summary: 'Get the default Fund Account per classification from Default Accounts (Petty Cash Fund, Revolving Fund)' })
  @ApiOkResponse({ type: FundDefaultAccountsResponseDto })
  findDefaultAccounts(@CurrentUser() user: AuthUser) {
    return this.fundService.findDefaultAccounts(user);
  }

  @Get(':id/balance')
  @ApiOperation({ summary: 'Get the fund balance as of a cutoff (default now)' })
  @ApiQuery({ name: 'asOf', required: false, type: String, description: 'ISO date-time cutoff' })
  @ApiOkResponse({ type: FundBalanceResponseDto })
  getBalance(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('asOf') asOf?: string) {
    return this.fundService.getBalance(user, id, asOf);
  }

  @Get(':id/history')
  @ApiOperation({ summary: 'Get the fund history: cash movements with a running balance, custodian periods and counts' })
  @ApiOkResponse({ type: FundHistoryResponseDto })
  getHistory(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: GetFundHistoryQueryDto) {
    return this.fundService.getHistory(user, id, query);
  }

  @Get(':id/opening')
  @ApiOperation({ summary: 'Get the Existing Fund opening of a fund (live or latest) and its history' })
  @ApiOkResponse({ type: FundOpeningContainerResponseDto })
  getOpening(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.fundOpening.getOpening(user, id);
  }

  @Get(':id/opening/candidates')
  @ApiOperation({ summary: 'App vouchers an Existing Fund opening can adopt (released, unlinked, not replenished)' })
  @ApiOkResponse({ type: FundOpeningCandidatesResponseDto })
  findOpeningCandidates(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.fundOpening.findCandidates(user, id);
  }

  @Post(':id/opening')
  @ApiOperation({ summary: 'Save the draft Existing Fund opening (optionally submit it)' })
  @ApiOkResponse({ type: SaveFundOpeningResponseDto })
  saveOpening(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveFundOpeningDto) {
    return this.fundOpening.save(user, id, dto);
  }

  @Patch(':id/opening/status')
  @ApiOperation({ summary: 'Submit, recall or cancel the Existing Fund opening (approval is done in Approval Management)' })
  @ApiOkResponse({ type: SaveFundOpeningResponseDto })
  updateOpeningStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateFundOpeningStatusDto) {
    return this.fundOpening.updateStatus(user, id, dto);
  }

  @Patch(':id/limit/status')
  @ApiOperation({ summary: 'Recall the Authorized Fund Amount change awaiting approval (approval is done in Approval Management)' })
  @ApiOkResponse({ schema: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'] } })
  updateLimitStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateFundLimitStatusDto) {
    return this.fundLimit.updateStatus(user, id, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get fund details by ID' })
  @ApiOkResponse({ type: FundsContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.fundService.findOne(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get fund audit trail' })
  @ApiOkResponse({ description: 'Fund audit trail retrieved.' })
  @ApiQuery({ name: 'all', required: false, type: Boolean })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.fundService.getAuditTrail(user, id, all === 'true');
  }

  @Post()
  @ApiOperation({ summary: 'Create a fund (starts as Pending)' })
  @ApiCreatedResponse({ type: SaveFundsResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateFundsDto) {
    return this.fundService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a fund; custodian, responsibility center, currency and branch are fixed once funded' })
  @ApiOkResponse({ type: SaveFundsResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateFundsDto) {
    return this.fundService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Suspend, reactivate, initiate or cancel the closure of a fund' })
  @ApiOkResponse({ type: SaveFundsResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateFundsStatusDto) {
    return this.fundService.updateStatus(user, id, dto);
  }

  @Post(':id/turnover')
  @ApiOperation({ summary: 'Complete a custodian turnover from an approved, settled TURNOVER count sheet' })
  @ApiOkResponse({ type: SaveFundsResponseDto })
  turnover(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: FundTurnoverDto) {
    return this.fundService.turnover(user, id, dto);
  }

  @Post(':id/close')
  @ApiOperation({ summary: 'Close a fund being closed once its final count is settled and its cash returned' })
  @ApiOkResponse({ type: SaveFundsResponseDto })
  close(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: FundCloseDto) {
    return this.fundService.close(user, id, dto);
  }
}
