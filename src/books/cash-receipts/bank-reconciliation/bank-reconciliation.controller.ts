import { Body, Controller, Get, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { BankReconciliationService } from './bank-reconciliation.service';
import { ClearBankStatementLineDto, ConfirmBankStatementCheckDto, SaveBankStatementDto } from './dto/bank-reconciliation.dto';
import { MAX_OCR_FILE_SIZE_BYTES } from '../../ocr/ocr.service';
import type { UploadedOcrDocumentFile } from '../../ocr/types/uploaded-ocr-document-file.type';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Bank Reconciliation')
@Controller({ path: 'cash-receipts/bank-reconciliation', version: '1' })
export class BankReconciliationController {
  constructor(private readonly reconciliations: BankReconciliationService) {}

  @Get()
  @ApiOperation({ summary: 'List saved bank statement reconciliations for a branch' })
  @ApiOkResponse({ description: 'Saved bank statement reconciliations retrieved.' })
  list(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.reconciliations.list(user, Number(branchUnitId));
  }

  @Get('book-balance')
  @ApiOperation({ summary: 'Get posted journal balance for a bank account through the BR date' })
  @ApiOkResponse({ description: 'Posted journal balance for the bank account retrieved.' })
  bookBalance(
    @CurrentUser() user: AuthUser,
    @Query('branchUnitId') branchUnitId: string,
    @Query('bankAccountId') bankAccountId: string,
    @Query('endingDate') endingDate: string,
  ) {
    return this.reconciliations.bookBalance(user, Number(branchUnitId), bankAccountId, endingDate);
  }

  @Get('released-checks')
  @ApiOperation({ summary: 'List released DV checks for a bank account through the BR date' })
  @ApiOkResponse({ description: 'Released checks for the bank account retrieved.' })
  releasedChecks(
    @CurrentUser() user: AuthUser,
    @Query('branchUnitId') branchUnitId: string,
    @Query('bankAccountId') bankAccountId: string,
    @Query('endingDate') endingDate: string,
  ) {
    return this.reconciliations.releasedCheckCandidates(user, Number(branchUnitId), bankAccountId, endingDate);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get saved bank statement lines, matches, and audit events' })
  @ApiOkResponse({ description: 'Saved bank statement reconciliation details retrieved.' })
  one(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reconciliations.one(user, id);
  }

  @Post('statement')
  @ApiOperation({ summary: 'Save a bank statement and clear unique exact deposit matches' })
  @ApiCreatedResponse({ description: 'Bank statement saved with its parsed lines and match results.' })
  saveStatement(@CurrentUser() user: AuthUser, @Body() dto: SaveBankStatementDto) {
    return this.reconciliations.saveStatement(user, dto);
  }

  @Post('statement/extract')
  @ApiOperation({ summary: 'Extract statement table rows from a PDF or image for user review' })
  @ApiConsumes('multipart/form-data')
  @ApiOkResponse({ description: 'Extracted table rows ready for the bank statement preview.' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_OCR_FILE_SIZE_BYTES } }))
  extractStatement(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedOcrDocumentFile | undefined) {
    return this.reconciliations.extractStatement(user, file);
  }

  @Patch(':id/lines/:lineId/clear')
  @ApiOperation({ summary: 'Manually clear a bank statement credit against a posted deposit' })
  @ApiOkResponse({ description: 'Statement line matched to the posted bank deposit.' })
  clear(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('lineId') lineId: string, @Body() dto: ClearBankStatementLineDto) {
    return this.reconciliations.clear(user, id, lineId, dto);
  }

  @Patch(':id/lines/:lineId/unclear')
  @ApiOperation({ summary: 'Unclear a previously matched bank deposit' })
  @ApiOkResponse({ description: 'Statement line deposit match removed.' })
  unclear(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('lineId') lineId: string) {
    return this.reconciliations.unclear(user, id, lineId);
  }

  @Patch(':id/lines/:lineId/confirm-check')
  @ApiOperation({ summary: 'Confirm a released check match and mark it finally cleared' })
  @ApiOkResponse({ description: 'Released check confirmed and marked as finally cleared.' })
  confirmCheck(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('lineId') lineId: string, @Body() dto: ConfirmBankStatementCheckDto) {
    return this.reconciliations.confirmCheck(user, id, lineId, dto);
  }
}
