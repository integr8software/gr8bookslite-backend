import { Body, Controller, Get, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { AccountingSetupService } from './accounting-setup.service';
import {
  AnalyzeSetupRecordsDto,
  AnalyzeWorkbookDto,
  AnalyzeWorkbookResponseDto,
  PreviewChartWorkbookDto,
  PreviewChartWorkbookResponseDto,
  SetupRecordsDto,
  AccountingSetupRecommendationsResponseDto,
  AccountingSetupStatusResponseDto,
  CompleteAccountingSetupDto,
  CompleteAccountingSetupResponseDto,
  ImportChartOfAccountsDto,
  ImportChartOfAccountsResponseDto,
  StandardRecordGroupDto,
  SaveAccountingSetupDraftDto,
  AccountingSetupDraftResponseDto,
} from './dto/accounting-setup.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Accounting Setup')
@Controller({
  path: 'accounting-setup',
  version: '1',
})
export class AccountingSetupController {
  constructor(private readonly accountingSetupService: AccountingSetupService) {}

  @Get('status')
  @ApiOperation({ summary: 'Get whether the company has finished accounting setup' })
  @ApiOkResponse({ type: AccountingSetupStatusResponseDto })
  getStatus(@CurrentUser() user: AuthUser) {
    return this.accountingSetupService.getStatus(user);
  }

  @Post('standard')
  @ApiOperation({ summary: 'Use the standard Chart of Accounts with its Default Accounts; its default records are chosen at Finish' })
  @ApiOkResponse({ type: AccountingSetupStatusResponseDto })
  useStandardChart(@CurrentUser() user: AuthUser) {
    return this.accountingSetupService.useStandardChart(user);
  }

  @Post('reset')
  @ApiOperation({ summary: 'Start over: delete the saved chart and its Default Accounts before setup is finished' })
  @ApiOkResponse({ type: AccountingSetupStatusResponseDto })
  reset(@CurrentUser() user: AuthUser) {
    return this.accountingSetupService.reset(user);
  }

  @Get('draft')
  @ApiOperation({ summary: 'Get the setup wizard draft (its unsaved work)' })
  @ApiOkResponse({ type: AccountingSetupDraftResponseDto })
  getDraft(@CurrentUser() user: AuthUser) {
    return this.accountingSetupService.getDraft(user);
  }

  @Put('draft')
  @ApiOperation({ summary: 'Save the setup wizard draft until setup is finished' })
  saveDraft(@CurrentUser() user: AuthUser, @Body() dto: SaveAccountingSetupDraftDto) {
    return this.accountingSetupService.saveDraft(user, dto);
  }

  @Get('standard/records')
  @ApiOperation({ summary: 'List the default record groups the standard chart can seed' })
  @ApiOkResponse({ type: [StandardRecordGroupDto] })
  getStandardRecordGroups(@CurrentUser() user: AuthUser) {
    return this.accountingSetupService.getStandardRecordGroups(user);
  }

  @Post('workbook/analyze')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Find which sheets of an uploaded workbook hold a chart, bank accounts, parties or records, and map their columns' })
  @ApiOkResponse({ type: AnalyzeWorkbookResponseDto })
  analyzeWorkbook(@CurrentUser() user: AuthUser, @Body() dto: AnalyzeWorkbookDto) {
    return this.accountingSetupService.analyzeWorkbook(user, dto);
  }

  @Post('chart/preview')
  @ApiOperation({ summary: 'Turn a mapped chart sheet into accounts and check them, without saving' })
  @ApiOkResponse({ type: PreviewChartWorkbookResponseDto })
  previewChart(@CurrentUser() user: AuthUser, @Body() dto: PreviewChartWorkbookDto) {
    return this.accountingSetupService.previewChart(user, dto);
  }

  @Post('records/analyze')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "Sort the company's own record list into disbursement types, collection types and services" })
  @ApiOkResponse({ type: SetupRecordsDto })
  analyzeRecords(@CurrentUser() user: AuthUser, @Body() dto: AnalyzeSetupRecordsDto) {
    return this.accountingSetupService.analyzeRecords(user, dto);
  }

  @Post('import')
  @ApiOperation({ summary: "Upload the company's own Chart of Accounts" })
  @ApiOkResponse({ type: ImportChartOfAccountsResponseDto })
  importChart(@CurrentUser() user: AuthUser, @Body() dto: ImportChartOfAccountsDto) {
    return this.accountingSetupService.importChart(user, dto);
  }

  @Post('recommendations')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Suggest Default Accounts and records from the uploaded chart' })
  @ApiOkResponse({ type: AccountingSetupRecommendationsResponseDto })
  recommend(@CurrentUser() user: AuthUser) {
    return this.accountingSetupService.recommend(user);
  }

  @Post('complete')
  @ApiOperation({ summary: 'Save the chosen accounts, create the selected records and finish setup' })
  @ApiOkResponse({ type: CompleteAccountingSetupResponseDto })
  complete(@CurrentUser() user: AuthUser, @Body() dto: CompleteAccountingSetupDto) {
    return this.accountingSetupService.complete(user, dto);
  }
}
