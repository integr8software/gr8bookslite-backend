import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import { ChartOfAccountsLookupService } from './lookups/chart-of-accounts-lookup.service';
import {
  ChartAccountContainerResponseDto,
  ChartAccountDeleteResponseDto,
  ChartAccountListResponseDto,
  ChartAccountNextCodeResponseDto,
  ChartAccountOptionsResponseDto,
  ChartAccountSaveResponseDto,
  ChartAccountTreeResponseDto,
} from './dto/chart-account-response.dto';
import { CreateChartAccountDto } from './dto/create-chart-account.dto';
import { GetChartAccountListQueryDto } from './dto/get-chart-account-list-query.dto';
import { GetNextChartAccountCodeQueryDto } from './dto/get-next-chart-account-code-query.dto';
import { UpdateChartAccountStatusDto } from './dto/update-chart-account-status.dto';
import { UpdateChartAccountDto } from './dto/update-chart-account.dto';
import { AnalyzeChartAccountImportDto, AnalyzeChartAccountImportResponseDto } from './dto/analyze-chart-account-import.dto';
import { ChartAccountImportAnalysisService } from './chart-account-import-analysis.service';
import { ChartAccountReplacementService } from './chart-account-replacement.service';
import { ReplaceChartAccountsDto } from './dto/replace-chart-accounts.dto';
import {
  LatestChartReplacementResponseDto,
  ReplaceChartAccountsResponseDto,
  RestoreChartReplacementResponseDto,
} from './dto/chart-account-replacement-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Chart of Accounts')
@Controller({
  path: 'financial-setup/chart-of-accounts',
  version: '1',
})
export class ChartOfAccountsController {
  constructor(
    private readonly chartOfAccountsService: ChartOfAccountsService,
    private readonly chartOfAccountsLookupService: ChartOfAccountsLookupService,
    private readonly chartAccountImportAnalysisService: ChartAccountImportAnalysisService,
    private readonly chartAccountReplacementService: ChartAccountReplacementService,
  ) {}

  @Post('import/analyze')
  @HttpCode(200)
  @ApiOperation({ summary: 'Suggest chart account import column mappings for review' })
  @ApiOkResponse({ type: AnalyzeChartAccountImportResponseDto })
  analyzeImport(@CurrentUser() user: AuthUser, @Body() dto: AnalyzeChartAccountImportDto) {
    return this.chartAccountImportAnalysisService.analyze(user, dto.headers);
  }

  @Get('import/replacements/latest')
  @ApiOperation({ summary: 'Get the latest restorable Chart of Accounts replacement' })
  @ApiOkResponse({ type: LatestChartReplacementResponseDto })
  latestReplacement(@CurrentUser() user: AuthUser) {
    return this.chartAccountReplacementService.latest(user);
  }

  @Post('import/replace')
  @HttpCode(200)
  @ApiOperation({ summary: 'Atomically replace the company Chart of Accounts and back up linked setup records' })
  @ApiOkResponse({ type: ReplaceChartAccountsResponseDto })
  replaceImport(@CurrentUser() user: AuthUser, @Body() dto: ReplaceChartAccountsDto) {
    return this.chartAccountReplacementService.replace(user, dto);
  }

  @Post('import/replacements/:id/restore')
  @HttpCode(200)
  @ApiOperation({ summary: 'Restore a previous Chart of Accounts and its linked setup records' })
  @ApiOkResponse({ type: RestoreChartReplacementResponseDto })
  restoreReplacement(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.chartAccountReplacementService.restore(user, id);
  }

  @Get()
  @ApiOperation({ summary: 'Get list of chart of account records' })
  @ApiOkResponse({ type: ChartAccountListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetChartAccountListQueryDto) {
    return this.chartOfAccountsService.findAll(user, query);
  }

  @Get('options')
  @ApiOperation({ summary: 'Get chart of account options' })
  @ApiOkResponse({ type: ChartAccountOptionsResponseDto })
  findOptions(@CurrentUser() user: AuthUser, @Query() query: GetChartAccountListQueryDto) {
    return this.chartOfAccountsLookupService.findAllOptionsForCompanyUser(user, query);
  }

  @Get('options/posting-accounts')
  @ApiOperation({ summary: 'Get posting chart of account options' })
  @ApiOkResponse({ type: ChartAccountOptionsResponseDto })
  findPostingAccounts(@CurrentUser() user: AuthUser, @Query() query: GetChartAccountListQueryDto) {
    return this.chartOfAccountsLookupService.findPostingOptionsForCompanyUser(user, query);
  }

  @Get('options/all-accounts')
  @ApiOperation({ summary: 'Get all chart of account options' })
  @ApiOkResponse({ type: ChartAccountOptionsResponseDto })
  findAllAccounts(@CurrentUser() user: AuthUser, @Query() query: GetChartAccountListQueryDto) {
    return this.chartOfAccountsLookupService.findAllOptionsForCompanyUser(user, query);
  }

  @Get('tree')
  @ApiOperation({ summary: 'Get chart of accounts tree' })
  @ApiOkResponse({ type: ChartAccountTreeResponseDto })
  findTree(@CurrentUser() user: AuthUser) {
    return this.chartOfAccountsService.findTree(user);
  }

  @Get('next-code')
  @ApiOperation({ summary: 'Get next chart of account code' })
  @ApiOkResponse({ type: ChartAccountNextCodeResponseDto })
  findNextCode(@CurrentUser() user: AuthUser, @Query() query: GetNextChartAccountCodeQueryDto) {
    return this.chartOfAccountsService.findNextCode(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get chart of account details by ID' })
  @ApiOkResponse({ type: ChartAccountContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.chartOfAccountsService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a chart of account record' })
  @ApiCreatedResponse({ type: ChartAccountSaveResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateChartAccountDto) {
    return this.chartOfAccountsService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a chart of account record' })
  @ApiOkResponse({ type: ChartAccountSaveResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateChartAccountDto) {
    return this.chartOfAccountsService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update chart of account status' })
  @ApiOkResponse({ type: ChartAccountSaveResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateChartAccountStatusDto) {
    return this.chartOfAccountsService.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete an unused chart of account record' })
  @ApiOkResponse({ type: ChartAccountDeleteResponseDto })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.chartOfAccountsService.remove(user, id);
  }
}
