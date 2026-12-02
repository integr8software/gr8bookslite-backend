import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { JournalVoucherCopySourceService } from './copy-from/journal-voucher-copy-source.service';
import { GetJournalVoucherCopyFromCandidatesQueryDto } from './copy-from/dto/get-journal-voucher-copy-from-candidates-query.dto';
import { JournalVoucherCopyFromCandidatesResponseDto } from './copy-from/dto/journal-voucher-copy-from-candidate.dto';
import { CreateJournalVoucherDto } from './dto/create-journal-voucher.dto';
import { AnalyzeJournalVoucherImportDto, AnalyzeJournalVoucherImportResponseDto } from './dto/analyze-journal-voucher-import.dto';
import { GetJournalVoucherListQueryDto } from './dto/get-journal-voucher-list-query.dto';
import { UpdateJournalVoucherStatusDto } from './dto/update-journal-voucher-status.dto';
import { UpdateJournalVoucherDto } from './dto/update-journal-voucher.dto';
import { JournalVoucherLookupService } from './services/journal-voucher-lookup.service';
import { JournalVoucherService } from './journal-voucher.service';
import { JournalVoucherImportAnalysisService } from './journal-voucher-import-analysis.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Journal Voucher')
@Controller({
  path: 'general-journal/journal-voucher',
  version: '1',
})
export class JournalVoucherController {
  constructor(
    private readonly journalVoucherService: JournalVoucherService,
    private readonly journalVoucherLookupService: JournalVoucherLookupService,
    private readonly journalVoucherCopySourceService: JournalVoucherCopySourceService,
    private readonly journalVoucherImportAnalysisService: JournalVoucherImportAnalysisService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List journal vouchers' })
  @ApiOkResponse({ description: 'Journal vouchers retrieved.' })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetJournalVoucherListQueryDto) {
    return this.journalVoucherService.findAll(user, query);
  }

  @Get('lookups')
  @ApiOperation({ summary: 'Get journal voucher lookup options' })
  @ApiOkResponse({ description: 'Journal voucher lookup options retrieved.' })
  findLookupOptions(@CurrentUser() user: AuthUser) {
    return this.journalVoucherLookupService.findOptions(user);
  }

  @Get('maintenance-types')
  @ApiOperation({ summary: 'List combined active service, collection, and disbursement maintenance types' })
  @ApiOkResponse({ description: 'Combined active service, collection, and disbursement maintenance types.' })
  findMaintenanceTypes(@CurrentUser() user: AuthUser) {
    return this.journalVoucherLookupService.findMaintenanceTypes(user);
  }

  @Post('import/analyze')
  @ApiOperation({ summary: 'Suggest journal voucher detail import column mappings' })
  @ApiOkResponse({ type: AnalyzeJournalVoucherImportResponseDto })
  analyzeImport(@CurrentUser() user: AuthUser, @Body() dto: AnalyzeJournalVoucherImportDto) {
    return this.journalVoucherImportAnalysisService.analyze(user, dto.headers);
  }

  @Get('copy-from/candidates')
  @ApiOperation({ summary: 'List available Journal Voucher lines for Copy From' })
  @ApiOkResponse({ description: 'Available Journal Voucher lines for Copy From.', type: JournalVoucherCopyFromCandidatesResponseDto })
  findCopyFromCandidates(@CurrentUser() user: AuthUser, @Query() query: GetJournalVoucherCopyFromCandidatesQueryDto) {
    return this.journalVoucherCopySourceService.findCandidates(user, query);
  }

  @Get('payment-voucher-usage')
  @ApiOperation({ summary: 'List payment voucher sources already used by active journal vouchers' })
  @ApiOkResponse({ description: 'Payment voucher source usage retrieved.' })
  findPaymentVoucherUsage(@CurrentUser() user: AuthUser, @Query() query: GetJournalVoucherListQueryDto) {
    return this.journalVoucherService.findPaymentVoucherUsage(user, query.branchUnitId);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get audit trail for a journal voucher' })
  @ApiOkResponse({ description: 'Journal voucher audit trail retrieved.' })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.journalVoucherService.getAuditTrail(user, id, all === 'true');
  }

  @Post(':id/view')
  @ApiOperation({ summary: 'Record a journal voucher view' })
  @ApiOkResponse({ description: 'Journal voucher view recorded.' })
  recordView(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('mode') mode?: string) {
    return this.journalVoucherService.recordView(user, id, mode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a journal voucher by ID' })
  @ApiOkResponse({ description: 'Journal voucher retrieved.' })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: GetJournalVoucherListQueryDto) {
    return this.journalVoucherService.findOne(user, id, query.branchUnitId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a journal voucher' })
  @ApiCreatedResponse({ description: 'Journal voucher created.' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateJournalVoucherDto) {
    return this.journalVoucherService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a journal voucher' })
  @ApiOkResponse({ description: 'Journal voucher updated.' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateJournalVoucherDto) {
    return this.journalVoucherService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update a journal voucher status' })
  @ApiOkResponse({ description: 'Journal voucher status updated.' })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateJournalVoucherStatusDto) {
    return this.journalVoucherService.updateStatus(user, id, dto);
  }
}
