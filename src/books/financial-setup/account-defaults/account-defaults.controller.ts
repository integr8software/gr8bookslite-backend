import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { AccountDefaultsService } from './account-defaults.service';
import { AccountDefaultsResponseDto, AccountDefaultsSaveResponseDto, UpdateAccountDefaultsDto } from './dto/account-defaults.dto';
import { CashAccountSelectionDto } from './dto/cash-account-selection.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Account Defaults')
@Controller({
  path: 'financial-setup',
  version: '1',
})
export class AccountDefaultsController {
  constructor(private readonly accountDefaultsService: AccountDefaultsService) {}

  @Get('account-defaults')
  @ApiOperation({ summary: 'Get the Default Accounts the modules use, tax accounts included' })
  @ApiOkResponse({ type: AccountDefaultsResponseDto })
  findAccountDefaults(@CurrentUser() user: AuthUser) {
    return this.accountDefaultsService.findAll(user, 'general');
  }

  @Put('account-defaults')
  @ApiOperation({ summary: 'Save Default Accounts' })
  @ApiOkResponse({ type: AccountDefaultsSaveResponseDto })
  updateAccountDefaults(@CurrentUser() user: AuthUser, @Body() dto: UpdateAccountDefaultsDto) {
    return this.accountDefaultsService.update(user, 'general', dto);
  }

  @Get('account-defaults/cash-account-selection')
  @ApiOperation({ summary: 'Get how Cash Vouchers pick their cash account' })
  @ApiOkResponse({ type: CashAccountSelectionDto })
  getCashAccountSelection(@CurrentUser() user: AuthUser) {
    return this.accountDefaultsService.getCashAccountSelection(user);
  }

  @Put('account-defaults/cash-account-selection')
  @ApiOperation({ summary: 'Save how Cash Vouchers pick their cash account' })
  @ApiOkResponse({ type: CashAccountSelectionDto })
  saveCashAccountSelection(@CurrentUser() user: AuthUser, @Body() dto: CashAccountSelectionDto) {
    return this.accountDefaultsService.saveCashAccountSelection(user, dto);
  }

  @Get('accounting-setup/default-accounts')
  @ApiOperation({ summary: 'Get every default account, tax accounts included, for the Accounting Setup wizard' })
  @ApiOkResponse({ type: AccountDefaultsResponseDto })
  findSetupAccountDefaults(@CurrentUser() user: AuthUser) {
    return this.accountDefaultsService.findAll(user, 'setup');
  }

  @Put('accounting-setup/default-accounts')
  @ApiOperation({ summary: 'Save the default accounts, tax accounts included, from the Accounting Setup wizard' })
  @ApiOkResponse({ type: AccountDefaultsSaveResponseDto })
  updateSetupAccountDefaults(@CurrentUser() user: AuthUser, @Body() dto: UpdateAccountDefaultsDto) {
    return this.accountDefaultsService.update(user, 'setup', dto);
  }
}
