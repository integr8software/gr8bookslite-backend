import { Body, Controller, Get, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CashAndCheckReleaseService } from './cash-and-check-release.service';
import {
  CashAndCheckReleaseListResponseDto,
  CashAndCheckReleaseRecordDto,
  GetCashAndCheckReleaseListQueryDto,
  SetCashAndCheckReleaseStatusDto,
} from './dto/cash-and-check-release.dto';

@ApiTags('Cash And Check Release')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'cash-disbursements/cash-and-check-release', version: '1' })
export class CashAndCheckReleaseController {
  constructor(private readonly service: CashAndCheckReleaseService) {}

  @Get()
  @ApiOperation({ summary: 'List the cash of Posted or Closed Cash Vouchers and the checks of Posted or Closed Disbursement Vouchers with their status' })
  @ApiOkResponse({ type: CashAndCheckReleaseListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetCashAndCheckReleaseListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Patch('status')
  @ApiOperation({ summary: 'Release or unrelease the cash of a Cash Voucher, or release, clear, cancel or unrelease one check' })
  @ApiOkResponse({ type: CashAndCheckReleaseRecordDto })
  setStatus(@CurrentUser() user: AuthUser, @Body() dto: SetCashAndCheckReleaseStatusDto) {
    return this.service.setStatus(user, dto);
  }
}
