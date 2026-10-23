import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { AccountsPayableVoucherService } from './accounts-payable-voucher.service';
import { AccountsPayableVoucherCopySourceService } from './copy-from/accounts-payable-voucher-copy-source.service';
import { AccountsPayableVoucherCopyFromCandidatesResponseDto } from './copy-from/dto/accounts-payable-voucher-copy-from-candidate.dto';
import { GetAccountsPayableVoucherCopyFromCandidatesQueryDto } from './copy-from/dto/get-accounts-payable-voucher-copy-from-candidates-query.dto';
import { CreateAccountsPayableVoucherDto } from './dto/create-accounts-payable-voucher.dto';
import { GetAccountsPayableVoucherListQueryDto } from './dto/get-accounts-payable-voucher-list-query.dto';
import { UpdateAccountsPayableVoucherDto } from './dto/update-accounts-payable-voucher.dto';
import { UpdateAccountsPayableVoucherStatusDto } from './dto/update-accounts-payable-voucher-status.dto';
import { AccountsPayableVoucherLookupService } from './services/accounts-payable-voucher-lookup.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Accounts Payable Voucher')
@Controller({
  path: 'accounts-payable/accounts-payable-voucher',
  version: '1',
})
export class AccountsPayableVoucherController {
  constructor(
    private readonly accountsPayableVoucherService: AccountsPayableVoucherService,
    private readonly accountsPayableVoucherLookupService: AccountsPayableVoucherLookupService,
    private readonly accountsPayableVoucherCopySourceService: AccountsPayableVoucherCopySourceService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List accounts payable vouchers' })
  @ApiOkResponse({ description: 'Accounts payable vouchers retrieved.' })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetAccountsPayableVoucherListQueryDto) {
    return this.accountsPayableVoucherService.findAll(user, query);
  }

  @Get('transaction-number')
  @ApiOperation({ summary: 'Suggest an accounts payable voucher transaction number' })
  @ApiOkResponse({ description: 'Accounts payable voucher transaction number retrieved.' })
  suggestTransactionNumber(@CurrentUser() user: AuthUser, @Query() query: GetAccountsPayableVoucherListQueryDto) {
    return this.accountsPayableVoucherService.suggestTransactionNumber(user, query.branchUnitId);
  }

  @Get('lookups/parties')
  @ApiOperation({ summary: 'Get accounts payable voucher party options' })
  @ApiOkResponse({ description: 'Accounts payable voucher party options retrieved.' })
  findPartyOptions(@CurrentUser() user: AuthUser) {
    return this.accountsPayableVoucherLookupService.findParties(user);
  }

  @Get('lookups/terms')
  @ApiOperation({ summary: 'Get accounts payable voucher term options' })
  @ApiOkResponse({ description: 'Accounts payable voucher term options retrieved.' })
  findTermOptions(@CurrentUser() user: AuthUser) {
    return this.accountsPayableVoucherLookupService.findTerms(user);
  }

  @Get('lookups/responsibility-centers')
  @ApiOperation({ summary: 'Get accounts payable voucher responsibility center options' })
  @ApiOkResponse({ description: 'Accounts payable voucher responsibility center options retrieved.' })
  findResponsibilityCenterOptions(@CurrentUser() user: AuthUser) {
    return this.accountsPayableVoucherLookupService.findResponsibilityCenters(user);
  }

  @Get('lookups/expense-types')
  @ApiOperation({ summary: 'Get accounts payable voucher expense type options' })
  @ApiOkResponse({ description: 'Accounts payable voucher expense type options retrieved.' })
  findExpenseTypeOptions(@CurrentUser() user: AuthUser) {
    return this.accountsPayableVoucherLookupService.findExpenseTypes(user);
  }

  @Get('lookups/posting-accounts')
  @ApiOperation({ summary: 'Get accounts payable voucher posting account options' })
  @ApiOkResponse({ description: 'Accounts payable voucher posting account options retrieved.' })
  findPostingAccountOptions(@CurrentUser() user: AuthUser) {
    return this.accountsPayableVoucherLookupService.findPostingAccounts(user);
  }

  @Get('lookups/payable-accounts')
  @ApiOperation({ summary: 'Get accounts payable voucher payable account options' })
  @ApiOkResponse({ description: 'Accounts payable voucher payable account options retrieved.' })
  findPayableAccountOptions(@CurrentUser() user: AuthUser) {
    return this.accountsPayableVoucherLookupService.findPayableAccounts(user);
  }

  @Get('copy-from/candidates')
  @ApiOperation({ summary: 'List available accounts payable vouchers for Copy From' })
  @ApiOkResponse({ description: 'Available accounts payable vouchers for Copy From.', type: AccountsPayableVoucherCopyFromCandidatesResponseDto })
  findCopyFromCandidates(@CurrentUser() user: AuthUser, @Query() query: GetAccountsPayableVoucherCopyFromCandidatesQueryDto) {
    return this.accountsPayableVoucherCopySourceService.findCandidates(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get an accounts payable voucher by ID' })
  @ApiOkResponse({ description: 'Accounts payable voucher retrieved.' })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: GetAccountsPayableVoucherListQueryDto) {
    return this.accountsPayableVoucherService.findOne(user, id, query.branchUnitId);
  }

  @Post()
  @ApiOperation({ summary: 'Create an accounts payable voucher' })
  @ApiCreatedResponse({ description: 'Accounts payable voucher created.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateAccountsPayableVoucherDto) {
    return this.accountsPayableVoucherService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an accounts payable voucher' })
  @ApiOkResponse({ description: 'Accounts payable voucher updated.' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateAccountsPayableVoucherDto) {
    return this.accountsPayableVoucherService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update an accounts payable voucher status' })
  @ApiOkResponse({ description: 'Accounts payable voucher status updated.' })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateAccountsPayableVoucherStatusDto) {
    return this.accountsPayableVoucherService.updateStatus(user, id, dto);
  }
}
