import { Body, Controller, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CashAdvanceTypeService } from './cash-advance-type.service';
import { CashAdvanceTypeAccountOptionsDto, CashAdvanceTypeListResponseDto, SaveCashAdvanceTypeResponseDto } from './dto/cash-advance-type-response.dto';
import { SaveCashAdvanceTypeDto, SetCashAdvanceTypeStatusDto } from './dto/save-cash-advance-type.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Cash Advance Type')
@Controller({ path: 'maintenance/cash-advance-type', version: '1' })
export class CashAdvanceTypeController {
  constructor(private readonly service: CashAdvanceTypeService) {}

  @Get('advance-accounts')
  @ApiOperation({
    summary: 'List Cash Advance account options',
    description:
      'Returns active expense Disbursement Types whose account is an active posting account. Requires Cash Advance Type or Cash Advance view permission.',
  })
  @ApiOkResponse({ type: CashAdvanceTypeAccountOptionsDto })
  advanceAccounts(@CurrentUser() user: AuthUser) {
    return this.service.advanceAccounts(user);
  }

  @Get()
  @ApiOperation({ summary: 'List company Cash Advance Types' })
  @ApiOkResponse({ type: CashAdvanceTypeListResponseDto })
  list(@CurrentUser() user: AuthUser) {
    return this.service.list(user);
  }

  @Post()
  @ApiOperation({ summary: 'Create a Cash Advance Type' })
  @ApiCreatedResponse({ type: SaveCashAdvanceTypeResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: SaveCashAdvanceTypeDto) {
    return this.service.save(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update a Cash Advance Type' })
  @ApiOkResponse({ type: SaveCashAdvanceTypeResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SaveCashAdvanceTypeDto) {
    return this.service.save(user, dto, id);
  }

  @Put(':id/status')
  @ApiOperation({ summary: 'Set Cash Advance Type status' })
  @ApiOkResponse({ type: SaveCashAdvanceTypeResponseDto })
  setStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SetCashAdvanceTypeStatusDto) {
    return this.service.setStatus(user, id, dto.status);
  }
}
