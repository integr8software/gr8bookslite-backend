import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { BankDepositSourceQueryDto } from './dto/bank-deposit-source-query.dto';
import { SaveBankDepositDto } from './dto/save-bank-deposit.dto';
import { BankDepositService } from './bank-deposit.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Bank Deposit')
@Controller({ path: 'cash-receipt/bank-deposit', version: '1' })
export class BankDepositController {
  constructor(private readonly service: BankDepositService) {}

  @Get()
  @ApiOperation({ summary: 'List bank deposits' })
  @ApiOkResponse({ description: 'Bank deposits retrieved.' })
  findAll(@CurrentUser() user: AuthUser, @Query() query: BankDepositSourceQueryDto) {
    return this.service.findAll(user, query.branchUnitId);
  }

  @Get('eligible-sources')
  @ApiOperation({ summary: 'List posted cash and check receipt items available for deposit' })
  @ApiOkResponse({ description: 'Eligible receipt items retrieved.' })
  findEligibleSources(@CurrentUser() user: AuthUser, @Query() query: BankDepositSourceQueryDto) {
    return this.service.findEligibleSources(user, query.branchUnitId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a bank deposit' })
  @ApiOkResponse({ description: 'Bank deposit retrieved.' })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Save a bank deposit draft' })
  @ApiCreatedResponse({ description: 'Bank deposit draft saved.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveBankDepositDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a bank deposit draft' })
  @ApiOkResponse({ description: 'Bank deposit draft updated.' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveBankDepositDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/post')
  @ApiOperation({ summary: 'Post a bank deposit' })
  @ApiOkResponse({ description: 'Bank deposit posted.' })
  post(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.post(user, id);
  }

  @Patch(':id/cancel')
  @ApiOperation({ summary: 'Cancel a bank deposit draft' })
  @ApiOkResponse({ description: 'Bank deposit draft cancelled.' })
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.cancel(user, id);
  }
}
