import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreatePurchaseRequestDto } from './dto/create-purchase-request.dto';
import { AnalyzePurchaseRequestImportDto } from './dto/analyze-purchase-request-import.dto';
import { AnalyzePurchaseRequestImportResponseDto } from './dto/analyze-purchase-request-import-response.dto';
import { GetPurchaseRequestListQueryDto } from './dto/get-purchase-request-list-query.dto';
import {
  PurchaseRequestContainerResponseDto,
  PurchaseRequestListResponseDto,
  PurchaseRequestRequestorContextResponseDto,
  PurchaseRequestTypesResponseDto,
} from './dto/purchase-request-response.dto';
import { UpdatePurchaseRequestDto } from './dto/update-purchase-request.dto';
import { UpdatePurchaseRequestStatusDto } from './dto/update-purchase-request-status.dto';
import { PurchaseRequestService } from './purchase-request.service';
import { PurchaseRequestImportAnalysisService } from './purchase-request-import-analysis.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Purchase Request')
@Controller({
  path: 'purchasing/purchase-request',
  version: '1',
})
export class PurchaseRequestController {
  constructor(
    private readonly purchaseRequestService: PurchaseRequestService,
    private readonly importAnalysisService: PurchaseRequestImportAnalysisService,
  ) {}

  @Post('import/analyze')
  @ApiOperation({ summary: 'Suggest purchase request detail import column mappings' })
  @ApiOkResponse({ type: AnalyzePurchaseRequestImportResponseDto })
  analyzeImport(@CurrentUser() user: AuthUser, @Body() dto: AnalyzePurchaseRequestImportDto) {
    return this.importAnalysisService.analyze(user, dto.headers);
  }

  @Get()
  @ApiOperation({ summary: 'List purchase requests' })
  @ApiOkResponse({ description: 'Purchase requests retrieved.', type: PurchaseRequestListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetPurchaseRequestListQueryDto) {
    return this.purchaseRequestService.findAll(user, query);
  }

  @Get('purchase-types')
  @ApiOperation({ summary: 'List supported purchase request types' })
  @ApiOkResponse({ description: 'Purchase request types retrieved.', type: PurchaseRequestTypesResponseDto })
  findPurchaseTypes(@CurrentUser() user: AuthUser) {
    return this.purchaseRequestService.findPurchaseTypes(user);
  }

  @Get('requestor-context')
  @ApiOperation({ summary: 'Get the default Requestor and override rule for a new purchase request' })
  @ApiQuery({ name: 'branchUnitId', required: false, type: Number })
  @ApiOkResponse({ description: 'Requestor context retrieved.', type: PurchaseRequestRequestorContextResponseDto })
  getRequestorContext(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId?: string) {
    return this.purchaseRequestService.getRequestorContext(user, branchUnitId ? Number(branchUnitId) : undefined);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get approval history for a purchase request' })
  @ApiOkResponse({ description: 'Purchase request approval history retrieved.' })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.purchaseRequestService.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get audit trail for a purchase request' })
  @ApiOkResponse({ description: 'Purchase request audit trail retrieved.' })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.purchaseRequestService.getAuditTrail(user, id, all === 'true');
  }

  @Post(':id/view')
  @ApiOperation({ summary: 'Record a purchase request view' })
  @ApiOkResponse({ description: 'Purchase request view recorded.' })
  recordView(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('mode') mode?: string) {
    return this.purchaseRequestService.recordView(user, id, mode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a purchase request' })
  @ApiOkResponse({ description: 'Purchase request retrieved.', type: PurchaseRequestContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.purchaseRequestService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a purchase request' })
  @ApiCreatedResponse({ description: 'Purchase request created.', type: PurchaseRequestContainerResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePurchaseRequestDto) {
    return this.purchaseRequestService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a purchase request' })
  @ApiOkResponse({ description: 'Purchase request updated.', type: PurchaseRequestContainerResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePurchaseRequestDto) {
    return this.purchaseRequestService.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update purchase request status' })
  @ApiOkResponse({ description: 'Purchase request status updated.', type: PurchaseRequestContainerResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePurchaseRequestStatusDto) {
    return this.purchaseRequestService.updateStatus(user, id, dto);
  }

  @Delete(':id/draft')
  @ApiOperation({ summary: 'Permanently delete a draft purchase request' })
  @ApiOkResponse({ description: 'Draft purchase request deleted.' })
  deleteDraft(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.purchaseRequestService.deleteDraft(user, id);
  }
}
