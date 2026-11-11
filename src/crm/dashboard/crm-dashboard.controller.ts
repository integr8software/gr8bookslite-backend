import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { CrmDashboardService } from './crm-dashboard.service';
import { CrmDashboardSummaryResponseDto } from './dto/crm-dashboard-summary.dto';

@ApiTags('CRM Dashboard')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'crm/dashboard',
  version: '1',
})
export class CrmDashboardController {
  constructor(private readonly dashboardService: CrmDashboardService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Get aggregated executive CRM metrics and graphs summary' })
  @ApiOkResponse({ type: CrmDashboardSummaryResponseDto })
  getSummary(@CurrentUser() user: AuthUser): Promise<CrmDashboardSummaryResponseDto> {
    return this.dashboardService.getSummary(user);
  }
}
