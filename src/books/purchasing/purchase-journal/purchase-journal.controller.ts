import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreatePurchaseJournalDto } from './dto/create-purchase-journal.dto';
import { GetPurchaseJournalListQueryDto } from './dto/get-purchase-journal-list-query.dto';
import { UpdatePurchaseJournalDto } from './dto/update-purchase-journal.dto';
import { UpdatePurchaseJournalStatusDto } from './dto/update-purchase-journal-status.dto';
import { PurchaseJournalService } from './purchase-journal.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Purchase Journal')
@Controller({
  path: 'purchasing/purchase-journal',
  version: '1',
})
export class PurchaseJournalController {
  constructor(private readonly purchaseJournalService: PurchaseJournalService) {}

  @Get()
  @ApiOperation({ summary: 'List purchase journals' })
  @ApiOkResponse({ description: 'Purchase journals retrieved.' })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetPurchaseJournalListQueryDto) {
    return this.purchaseJournalService.findAll(user, query);
  }

  @Get('transaction-number')
  @ApiOperation({ summary: 'Suggest the next purchase journal number' })
  @ApiOkResponse({ description: 'Next purchase journal number suggested.' })
  suggestTransactionNumber(@CurrentUser() user: AuthUser, @Query() query: GetPurchaseJournalListQueryDto) {
    return this.purchaseJournalService.suggestTransactionNumber(user, query.branchUnitId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a purchase journal' })
  @ApiOkResponse({ description: 'Purchase journal retrieved.' })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.purchaseJournalService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a purchase journal' })
  @ApiCreatedResponse({ description: 'Purchase journal created.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePurchaseJournalDto) {
    return this.purchaseJournalService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a purchase journal' })
  @ApiOkResponse({ description: 'Purchase journal updated.' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePurchaseJournalDto) {
    return this.purchaseJournalService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update purchase journal status' })
  @ApiOkResponse({ description: 'Purchase journal status updated.' })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePurchaseJournalStatusDto) {
    return this.purchaseJournalService.updateStatus(user, id, dto);
  }

  @Delete(':id/draft')
  @ApiOperation({ summary: 'Permanently delete a draft purchase journal' })
  @ApiOkResponse({ description: 'Draft purchase journal deleted.' })
  deleteDraft(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.purchaseJournalService.deleteDraft(user, id);
  }
}
