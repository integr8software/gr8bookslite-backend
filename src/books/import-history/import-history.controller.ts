import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { RecordImportHistoryDto } from './dto/record-import-history.dto';
import { AnalyzeTransactionUploadHeadersDto } from './dto/analyze-transaction-upload-headers.dto';
import { ImportHistoryService } from './import-history.service';
import { TransactionUploadHeaderAnalysisService } from './transaction-upload-header-analysis.service';
import { AnalyzeMasterImportHeadersDto } from './dto/analyze-master-import-headers.dto';
import { MasterImportHeaderAnalysisService } from './master-import-header-analysis.service';
import { ImportHeaderAnalysisResponseDto, ImportHistoryListResponseDto, RecordImportHistoryResponseDto } from './dto/import-history-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Import History')
@Controller({ path: 'maintenance/import-history', version: '1' })
export class ImportHistoryController {
  constructor(
    private readonly service: ImportHistoryService,
    private readonly headerAnalysis: TransactionUploadHeaderAnalysisService,
    private readonly masterHeaderAnalysis: MasterImportHeaderAnalysisService,
  ) {}

  @Post('transaction-uploader/analyze')
  @ApiOperation({ summary: 'Suggest transaction upload header mappings' })
  @ApiCreatedResponse({ type: ImportHeaderAnalysisResponseDto })
  analyzeTransactionHeaders(@CurrentUser() user: AuthUser, @Body() dto: AnalyzeTransactionUploadHeadersDto) {
    return this.headerAnalysis.analyze(user, dto);
  }

  @Post('master-data/analyze')
  @ApiOperation({ summary: 'Suggest master data import header mappings' })
  @ApiCreatedResponse({ type: ImportHeaderAnalysisResponseDto })
  analyzeMasterHeaders(@CurrentUser() user: AuthUser, @Body() dto: AnalyzeMasterImportHeadersDto) {
    return this.masterHeaderAnalysis.analyze(user, dto);
  }

  @Get(':moduleKey')
  @ApiOperation({ summary: 'List recent uploads for a module' })
  @ApiOkResponse({ type: ImportHistoryListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Param('moduleKey') moduleKey: string) {
    return this.service.findAll(user, moduleKey);
  }

  @Post(':moduleKey')
  @ApiOperation({ summary: 'Record an import result for a module' })
  @ApiCreatedResponse({ type: RecordImportHistoryResponseDto })
  record(@CurrentUser() user: AuthUser, @Param('moduleKey') moduleKey: string, @Body() dto: RecordImportHistoryDto) {
    return this.service.record(user, moduleKey, dto);
  }
}
