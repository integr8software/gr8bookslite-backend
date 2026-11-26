import { Body, Controller, Get, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CheckReleasingService } from './check-releasing.service';
import { CheckReleasingListResponseDto, CheckReleasingRecordDto, GetCheckReleasingListQueryDto, SetCheckReleasingStatusDto } from './dto/check-releasing.dto';

@ApiTags('Check Releasing')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'cash-disbursement/check-releasing', version: '1' })
export class CheckReleasingController {
  constructor(private readonly service: CheckReleasingService) {}

  @Get()
  @ApiOperation({ summary: 'List checks issued by Posted or Closed Disbursement Vouchers with their status' })
  @ApiOkResponse({ type: CheckReleasingListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetCheckReleasingListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Patch('status')
  @ApiOperation({ summary: 'Release, clear, cancel or unrelease one check' })
  @ApiOkResponse({ type: CheckReleasingRecordDto })
  setStatus(@CurrentUser() user: AuthUser, @Body() dto: SetCheckReleasingStatusDto) {
    return this.service.setStatus(user, dto);
  }
}
