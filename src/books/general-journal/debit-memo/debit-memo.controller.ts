import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateDebitMemoDto } from './dto/create-debit-memo.dto';
import { GetDebitMemoListQueryDto } from './dto/get-debit-memo-list-query.dto';
import { UpdateDebitMemoStatusDto } from './dto/update-debit-memo-status.dto';
import { UpdateDebitMemoDto } from './dto/update-debit-memo.dto';
import { DebitMemoLookupService } from './services/debit-memo-lookup.service';
import { DebitMemoService } from './debit-memo.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Debit Memo')
@Controller({
  path: 'general-journal/debit-memo',
  version: '1',
})
export class DebitMemoController {
  constructor(
    private readonly debitMemoService: DebitMemoService,
    private readonly debitMemoLookupService: DebitMemoLookupService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List debit memos' })
  @ApiOkResponse({ description: 'Debit memos retrieved.' })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetDebitMemoListQueryDto) {
    return this.debitMemoService.findAll(user, query);
  }

  @Get('transaction-number')
  @ApiOperation({ summary: 'Suggest next debit memo transaction number' })
  @ApiOkResponse({ description: 'Debit memo transaction number retrieved.' })
  suggestTransactionNumber(@CurrentUser() user: AuthUser, @Query() query: GetDebitMemoListQueryDto) {
    return this.debitMemoService.suggestTransactionNumber(user, query.branchUnitId);
  }

  @Get('lookups')
  @ApiOperation({ summary: 'Get lookup options for debit memo' })
  @ApiOkResponse({ description: 'Debit memo lookup options retrieved.' })
  findLookupOptions(@CurrentUser() user: AuthUser) {
    return this.debitMemoLookupService.findOptions(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get debit memo by ID' })
  @ApiOkResponse({ description: 'Debit memo retrieved.' })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: GetDebitMemoListQueryDto) {
    return this.debitMemoService.findOne(user, id, query.branchUnitId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a debit memo' })
  @ApiCreatedResponse({ description: 'Debit memo created.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateDebitMemoDto) {
    return this.debitMemoService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a debit memo' })
  @ApiOkResponse({ description: 'Debit memo updated.' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateDebitMemoDto) {
    return this.debitMemoService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update debit memo status' })
  @ApiOkResponse({ description: 'Debit memo status updated.' })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateDebitMemoStatusDto) {
    return this.debitMemoService.updateStatus(user, id, dto);
  }
}
