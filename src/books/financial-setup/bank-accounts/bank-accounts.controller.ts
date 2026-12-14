import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { BankAccountsService } from './bank-accounts.service';
import { BankAccountsLookupService } from './lookups/bank-accounts-lookup.service';
import {
  BankAccountContainerResponseDto,
  BankAccountListResponseDto,
  BankAccountOptionsResponseDto,
  BankUsedCheckNumbersListResponseDto,
  ImportBankAccountsResponseDto,
  SaveBankAccountResponseDto,
} from './dto/bank-account-response.dto';
import { CreateBankAccountDto } from './dto/create-bank-account.dto';
import { GetBankAccountListQueryDto } from './dto/get-bank-account-list-query.dto';
import { GetBankUsedCheckNumbersQueryDto } from './dto/get-bank-used-check-numbers-query.dto';
import { ImportBankAccountsDto } from './dto/import-bank-accounts.dto';
import { UpdateBankAccountStatusDto } from './dto/update-bank-account-status.dto';
import { UpdateBankAccountDto } from './dto/update-bank-account.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Bank Accounts')
@Controller({
  path: 'financial-setup/bank-accounts',
  version: '1',
})
export class BankAccountsController {
  constructor(
    private readonly bankAccountsService: BankAccountsService,
    private readonly bankAccountsLookupService: BankAccountsLookupService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of bank account records' })
  @ApiOkResponse({ type: BankAccountListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetBankAccountListQueryDto) {
    return this.bankAccountsService.findAll(user, query);
  }

  @Get('options')
  @ApiOperation({ summary: 'Get bank account options' })
  @ApiOkResponse({ type: BankAccountOptionsResponseDto })
  findOptions(@CurrentUser() user: AuthUser, @Query() query: GetBankAccountListQueryDto) {
    return this.bankAccountsLookupService.findOptionsForCompanyUser(user, query);
  }

  @Get('used-check-numbers')
  @ApiOperation({ summary: 'Get used check numbers per bank account, for suggesting the next free check number' })
  @ApiOkResponse({ type: BankUsedCheckNumbersListResponseDto })
  findUsedCheckNumbers(@CurrentUser() user: AuthUser, @Query() query: GetBankUsedCheckNumbersQueryDto) {
    return this.bankAccountsLookupService.findUsedCheckNumbersForCompanyUser(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get bank account details by ID' })
  @ApiOkResponse({ type: BankAccountContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.bankAccountsService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a bank account record' })
  @ApiCreatedResponse({ type: SaveBankAccountResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBankAccountDto) {
    return this.bankAccountsService.create(user, dto);
  }
  @Post('import')
  @ApiOperation({ summary: 'Import bank account records' })
  @ApiCreatedResponse({ type: ImportBankAccountsResponseDto })
  importBankAccounts(@CurrentUser() user: AuthUser, @Body() dto: ImportBankAccountsDto) {
    return this.bankAccountsService.importBankAccounts(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a bank account record' })
  @ApiOkResponse({ type: SaveBankAccountResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateBankAccountDto) {
    return this.bankAccountsService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update bank account status' })
  @ApiOkResponse({ type: SaveBankAccountResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateBankAccountStatusDto) {
    return this.bankAccountsService.updateStatus(user, id, dto);
  }
}
