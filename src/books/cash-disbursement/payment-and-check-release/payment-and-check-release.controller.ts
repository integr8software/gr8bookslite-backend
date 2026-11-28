import { Body, Controller, Get, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { PaymentAndCheckReleaseService } from './payment-and-check-release.service';
import {
  PaymentAndCheckReleaseListResponseDto,
  PaymentAndCheckReleaseRecordDto,
  GetPaymentAndCheckReleaseListQueryDto,
  SetPaymentAndCheckReleaseStatusDto,
} from './dto/payment-and-check-release.dto';

@ApiTags('Payment And Check Release')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'cash-disbursement/payment-and-check-release', version: '1' })
export class PaymentAndCheckReleaseController {
  constructor(private readonly service: PaymentAndCheckReleaseService) {}

  @Get()
  @ApiOperation({ summary: 'List checks issued by Posted or Closed Disbursement Vouchers with their status' })
  @ApiOkResponse({ type: PaymentAndCheckReleaseListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetPaymentAndCheckReleaseListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Patch('status')
  @ApiOperation({ summary: 'Release, clear, cancel or unrelease one check' })
  @ApiOkResponse({ type: PaymentAndCheckReleaseRecordDto })
  setStatus(@CurrentUser() user: AuthUser, @Body() dto: SetPaymentAndCheckReleaseStatusDto) {
    return this.service.setStatus(user, dto);
  }
}
