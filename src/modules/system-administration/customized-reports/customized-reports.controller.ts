import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CustomizedReportsService } from './customized-reports.service';
import { GetCustomizedReportLayoutQueryDto } from './dto/get-customized-report-layout-query.dto';
import { PreviewCustomizedReportDto } from './dto/preview-customized-report.dto';
import { PurchaseRequestCustomizedPreviewResponseDto, CustomizedReportLayoutContainerResponseDto } from './dto/customized-report-response.dto';
import { SaveCustomizedReportLayoutDto } from './dto/save-customized-report-layout.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Customized Reports')
@Controller({ path: 'system-administration/customized-reports', version: '1' })
export class CustomizedReportsController {
  constructor(private readonly service: CustomizedReportsService) {}

  @Get(':moduleCode')
  @ApiOperation({ summary: 'Get a customized report layout for the active company and branch' })
  @ApiOkResponse({ type: CustomizedReportLayoutContainerResponseDto })
  findLayout(@CurrentUser() user: AuthUser, @Param('moduleCode') moduleCode: string, @Query() query: GetCustomizedReportLayoutQueryDto) {
    return this.service.findLayout(user, moduleCode, query.branchUnitId);
  }

  @Put(':moduleCode')
  @ApiOperation({ summary: 'Save a customized report layout' })
  @ApiOkResponse({ type: CustomizedReportLayoutContainerResponseDto })
  saveLayout(@CurrentUser() user: AuthUser, @Param('moduleCode') moduleCode: string, @Body() dto: SaveCustomizedReportLayoutDto) {
    return this.service.saveLayout(user, moduleCode, dto);
  }

  @Post(':moduleCode/preview')
  @ApiOperation({ summary: 'Build a Purchase Request report preview payload from live transaction data' })
  @ApiOkResponse({ type: PurchaseRequestCustomizedPreviewResponseDto })
  preview(@CurrentUser() user: AuthUser, @Param('moduleCode') moduleCode: string, @Body() dto: PreviewCustomizedReportDto) {
    return this.service.getPurchaseRequestPreview(user, moduleCode, dto);
  }
}
