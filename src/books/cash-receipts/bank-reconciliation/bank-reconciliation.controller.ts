import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { BankReconciliationService } from './bank-reconciliation.service';
import { ClearBankStatementLineDto, ConfirmBankStatementCheckDto, SaveBankStatementDto } from './dto/bank-reconciliation.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Bank Reconciliation')
@Controller({ path: 'cash-receipts/bank-reconciliation', version: '1' })
export class BankReconciliationController {
  constructor(private readonly reconciliations: BankReconciliationService) {}

  @Get()
  @ApiOperation({ summary: 'List saved bank statement reconciliations for a branch' })
  list(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId: string) {
    return this.reconciliations.list(user, Number(branchUnitId));
  }

  @Get('book-balance')
  @ApiOperation({ summary: 'Get posted journal balance for a bank account through the BR date' })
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
  one(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reconciliations.one(user, id);
  }

  @Post('statement')
  @ApiOperation({ summary: 'Save a bank statement and clear unique exact deposit matches' })
  saveStatement(@CurrentUser() user: AuthUser, @Body() dto: SaveBankStatementDto) {
    return this.reconciliations.saveStatement(user, dto);
  }

  @Patch(':id/lines/:lineId/clear')
  @ApiOperation({ summary: 'Manually clear a bank statement credit against a posted deposit' })
  clear(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('lineId') lineId: string, @Body() dto: ClearBankStatementLineDto) {
    return this.reconciliations.clear(user, id, lineId, dto);
  }

  @Patch(':id/lines/:lineId/unclear')
  @ApiOperation({ summary: 'Unclear a previously matched bank deposit' })
  unclear(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('lineId') lineId: string) {
    return this.reconciliations.unclear(user, id, lineId);
  }

  @Patch(':id/lines/:lineId/confirm-check')
  @ApiOperation({ summary: 'Confirm a released check match and mark it finally cleared' })
  confirmCheck(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('lineId') lineId: string, @Body() dto: ConfirmBankStatementCheckDto) {
    return this.reconciliations.confirmCheck(user, id, lineId, dto);
  }
}
