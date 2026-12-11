import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { DisbursementVoucherService } from './disbursement-voucher.service';
import { DisbursementVoucherListResponseDto, DisbursementVoucherSingleResponseDto } from './dto/disbursement-voucher-response.dto';
import { CreateDisbursementVoucherDto } from './dto/create-disbursement-voucher.dto';
import { GetDisbursementVoucherListQueryDto } from './dto/get-disbursement-voucher-list-query.dto';
import { UpdateDisbursementVoucherStatusDto } from './dto/update-disbursement-voucher-status.dto';
import { UpdateDisbursementVoucherDto } from './dto/update-disbursement-voucher.dto';
import { AnalyzeDisbursementImportDto, AnalyzeDisbursementImportResponseDto } from './dto/analyze-disbursement-import.dto';
import { DisbursementVoucherImportAnalysisService } from './disbursement-voucher-import-analysis.service';
import { DisbursementVoucherCheckReleaseListDto, SetDisbursementVoucherCheckReleaseDto } from './dto/disbursement-voucher-check-release.dto';
import { DisbursementVoucherCheckReleaseService } from './services/disbursement-voucher-check-release.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Disbursement Voucher')
@Controller({
  path: 'cash-disbursements/disbursement-voucher',
  version: '1',
})
export class DisbursementVoucherController {
  constructor(
    private readonly disbursementVoucherService: DisbursementVoucherService,
    private readonly disbursementVoucherImportAnalysisService: DisbursementVoucherImportAnalysisService,
    private readonly checkReleaseService: DisbursementVoucherCheckReleaseService,
  ) {}

  @Post('import/analyze')
  @HttpCode(200)
  @ApiOperation({ summary: 'Suggest disbursement voucher import column mappings' })
  @ApiOkResponse({ type: AnalyzeDisbursementImportResponseDto })
  analyzeImport(@CurrentUser() user: AuthUser, @Body() dto: AnalyzeDisbursementImportDto) {
    return this.disbursementVoucherImportAnalysisService.analyze(user, dto.headers, dto.moduleCode ?? 'DV');
  }

  @Get()
  @ApiOperation({ summary: 'Get paginated list of disbursement voucher records' })
  @ApiOkResponse({ type: DisbursementVoucherListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetDisbursementVoucherListQueryDto) {
    return this.disbursementVoucherService.findAll(user, query);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get approval history for a disbursement voucher' })
  @ApiOkResponse({ description: 'Disbursement voucher approval history retrieved.' })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.disbursementVoucherService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get audit trail for a disbursement voucher' })
  @ApiOkResponse({ description: 'Disbursement voucher audit trail retrieved.' })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.disbursementVoucherService.getAuditTrail(user, id, all === 'true');
  }

  @Get(':id/checks')
  @ApiOperation({ summary: 'List the checks of a disbursement voucher with their release status' })
  @ApiOkResponse({ type: DisbursementVoucherCheckReleaseListDto })
  listChecks(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.checkReleaseService.list(user, id);
  }

  @Patch(':id/checks/release')
  @ApiOperation({
    summary: 'Release a disbursement voucher check, or correct a recorded release (correction reason required). No journal entry is created.',
  })
  @ApiOkResponse({ type: DisbursementVoucherCheckReleaseListDto })
  setCheckRelease(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SetDisbursementVoucherCheckReleaseDto) {
    return this.checkReleaseService.setRelease(user, id, dto);
  }

  @Post(':id/view')
  @ApiOperation({ summary: 'Record a disbursement voucher view' })
  @ApiOkResponse({ description: 'Disbursement voucher view recorded.' })
  recordView(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('mode') mode?: string) {
    return this.disbursementVoucherService.recordView(user, id, mode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get single disbursement voucher details by ID' })
  @ApiOkResponse({ type: DisbursementVoucherSingleResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: GetDisbursementVoucherListQueryDto) {
    return this.disbursementVoucherService.findOne(user, id, query.branchUnitId);
  }

  @Post()
  @ApiOperation({ summary: 'Create new disbursement voucher record' })
  @ApiCreatedResponse({ type: DisbursementVoucherSingleResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateDisbursementVoucherDto) {
    return this.disbursementVoucherService.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update existing disbursement voucher record' })
  @ApiOkResponse({ type: DisbursementVoucherSingleResponseDto })
  updatePut(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateDisbursementVoucherDto) {
    return this.disbursementVoucherService.update(user, id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Patch existing disbursement voucher record' })
  @ApiOkResponse({ type: DisbursementVoucherSingleResponseDto })
  updatePatch(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateDisbursementVoucherDto) {
    return this.disbursementVoucherService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update disbursement voucher status' })
  @ApiOkResponse({ type: DisbursementVoucherSingleResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateDisbursementVoucherStatusDto) {
    return this.disbursementVoucherService.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Cancel/soft-delete disbursement voucher record' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      properties: {
        message: { type: 'string', example: 'Disbursement Voucher record cancelled successfully.' },
      },
    },
  })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.disbursementVoucherService.remove(user, id);
  }
}
