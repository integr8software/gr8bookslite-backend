import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { BankDepositService } from './bank-deposit.service';
import { CreateBankDepositDto } from './bank-deposit.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Bank Deposit')
@Controller({ path: 'cash-receipt/bank-deposit', version: '1' })
export class BankDepositController {
  constructor(private readonly deposits: BankDepositService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.deposits.list(user, Number(branchUnitId));
  }

  @Get('available-receipts')
  available(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.deposits.availableReceipts(user, Number(branchUnitId));
  }

  @Get('banks')
  banks(@CurrentUser() user: AuthUser) {
    return this.deposits.banks(user);
  }

  @Get(':id')
  one(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.deposits.one(user, id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBankDepositDto) {
    return this.deposits.create(user, dto);
  }

  @Patch(':id/post')
  post(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.deposits.post(user, id);
  }

  @Patch(':id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.deposits.cancel(user, id);
  }
}
