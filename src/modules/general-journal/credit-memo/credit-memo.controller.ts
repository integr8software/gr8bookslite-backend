import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CreateCreditMemoDto } from './dto/create-credit-memo.dto';
import { GetCreditMemoListQueryDto } from './dto/get-credit-memo-list-query.dto';
import { UpdateCreditMemoStatusDto } from './dto/update-credit-memo-status.dto';
import { UpdateCreditMemoDto } from './dto/update-credit-memo.dto';
import { CreditMemoLookupService } from './services/credit-memo-lookup.service';
import { CreditMemoService } from './credit-memo.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Credit Memo')
@Controller({
  path: 'general-journal/credit-memo',
  version: '1',
})
export class CreditMemoController {
  constructor(
    private readonly creditMemoService: CreditMemoService,
    private readonly creditMemoLookupService: CreditMemoLookupService,
  ) {}

  @Get()
  @ApiOkResponse({ description: 'Credit memos retrieved.' })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetCreditMemoListQueryDto) {
    return this.creditMemoService.findAll(user, query);
  }

  @Get('transaction-number')
  @ApiOkResponse({ description: 'Credit memo transaction number retrieved.' })
  suggestTransactionNumber(@CurrentUser() user: AuthUser, @Query() query: GetCreditMemoListQueryDto) {
    return this.creditMemoService.suggestTransactionNumber(user, query.branchUnitId);
  }

  @Get('lookups')
  @ApiOkResponse({ description: 'Credit memo lookup options retrieved.' })
  findLookupOptions(@CurrentUser() user: AuthUser) {
    return this.creditMemoLookupService.findOptions(user);
  }

  @Get(':id')
  @ApiOkResponse({ description: 'Credit memo retrieved.' })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: GetCreditMemoListQueryDto) {
    return this.creditMemoService.findOne(user, id, query.branchUnitId);
  }

  @Post()
  @ApiCreatedResponse({ description: 'Credit memo created.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCreditMemoDto) {
    return this.creditMemoService.create(user, dto);
  }

  @Patch(':id')
  @ApiOkResponse({ description: 'Credit memo updated.' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCreditMemoDto) {
    return this.creditMemoService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOkResponse({ description: 'Credit memo status updated.' })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCreditMemoStatusDto) {
    return this.creditMemoService.updateStatus(user, id, dto);
  }
}
