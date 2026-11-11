import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import {
  SaveTransactionNumberSequenceResponseDto,
  TemporaryTransactionNumberPreviewResponseDto,
  TransactionNumberSequenceBootstrapResponseDto,
} from './dto/transaction-number-sequence-response.dto';
import { UpdateTransactionNumberSequenceDto } from './dto/update-transaction-number-sequence.dto';
import { ResetTransactionNumberSequenceDto } from './dto/reset-transaction-number-sequence.dto';
import { GenerateTransactionNumberDto } from './dto/generate-transaction-number.dto';
import { TransactionNumberSequencesService } from './transaction-number-sequences.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Transaction Number Sequences')
@Controller({
  path: 'system-administration/transaction-number-sequences',
  version: '1',
})
export class TransactionNumberSequencesController {
  constructor(private readonly transactionNumberSequencesService: TransactionNumberSequencesService) {}

  @Get('bootstrap')
  @Throttle({
    default: {
      limit: 120,
      ttl: 60_000,
    },
  })
  @ApiOperation({ summary: 'Get transaction number sequence bootstrap data' })
  @ApiOkResponse({ type: TransactionNumberSequenceBootstrapResponseDto })
  findBootstrap(@CurrentUser() user: AuthUser) {
    return this.transactionNumberSequencesService.findBootstrap(user);
  }

  @Get(':moduleId/temporary-preview')
  @ApiOperation({ summary: 'Preview the next temporary transaction number without reserving it' })
  @ApiOkResponse({ type: TemporaryTransactionNumberPreviewResponseDto })
  previewTemporary(
    @CurrentUser() user: AuthUser,
    @Param('moduleId', ParseIntPipe) moduleId: number,
    @Query('branchUnitId', ParseIntPipe) branchUnitId: number,
  ) {
    return this.transactionNumberSequencesService.previewTemporary(user, moduleId, branchUnitId);
  }

  @Patch(':moduleId')
  @Throttle({
    default: {
      limit: 30,
      ttl: 60_000,
    },
  })
  @ApiOkResponse({ type: SaveTransactionNumberSequenceResponseDto })
  @ApiOperation({ summary: 'Update transaction number setup' })
  update(@CurrentUser() user: AuthUser, @Param('moduleId', ParseIntPipe) moduleId: number, @Body() dto: UpdateTransactionNumberSequenceDto) {
    return this.transactionNumberSequencesService.update(user, moduleId, dto);
  }

  @Post(':moduleId/reset')
  @Throttle({
    default: {
      limit: 10,
      ttl: 60_000,
    },
  })
  @ApiOkResponse({ type: SaveTransactionNumberSequenceResponseDto })
  @ApiOperation({ summary: 'Reset transaction number sequence' })
  reset(@CurrentUser() user: AuthUser, @Param('moduleId', ParseIntPipe) moduleId: number, @Body() dto: ResetTransactionNumberSequenceDto) {
    return this.transactionNumberSequencesService.reset(user, moduleId, dto.startingNumber);
  }

  @Post(':moduleId/generate')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Generate and reserve the next transaction number' })
  @ApiOkResponse({ description: 'Transaction number generated.' })
  generate(@CurrentUser() user: AuthUser, @Param('moduleId', ParseIntPipe) moduleId: number, @Body() dto: GenerateTransactionNumberDto) {
    return this.transactionNumberSequencesService.generate(user, moduleId, dto.branchUnitId);
  }

  @Post(':moduleId/validate-starting-number')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Validate transaction number starting value' })
  @ApiOkResponse({ description: 'Transaction number starting value validated.' })
  validateStartingNumber(@CurrentUser() user: AuthUser, @Param('moduleId', ParseIntPipe) moduleId: number, @Body() dto: UpdateTransactionNumberSequenceDto) {
    return this.transactionNumberSequencesService.validateStartingNumber(user, moduleId, dto);
  }
}
