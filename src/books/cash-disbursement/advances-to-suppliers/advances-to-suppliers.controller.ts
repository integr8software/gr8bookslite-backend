import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { TransactionNumberSuggestionResponseDto } from '../../../common/dto/transaction-number-suggestion-response.dto';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { AdvancesToSuppliersService } from './advances-to-suppliers.service';
import { AdvanceToSupplierCopySourceService } from './copy-from/advance-to-supplier-copy-source.service';
import { AdvanceToSupplierCopyFromCandidatesResponseDto } from './copy-from/dto/advance-to-supplier-copy-from-candidate.dto';
import { GetAdvanceToSupplierCopyFromCandidatesQueryDto } from './copy-from/dto/get-advance-to-supplier-copy-from-candidates-query.dto';
import { AdvanceToSupplierListResponseDto, AdvanceToSupplierResponseDto } from './dto/advance-to-supplier-response.dto';
import { CreateAdvanceToSupplierDto } from './dto/create-advance-to-supplier.dto';
import { GetAdvanceToSupplierListQueryDto } from './dto/get-advance-to-supplier-list-query.dto';
import { UpdateAdvanceToSupplierStatusDto } from './dto/update-advance-to-supplier-status.dto';
import { UpdateAdvanceToSupplierDto } from './dto/update-advance-to-supplier.dto';

@ApiTags('Advances To Suppliers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'cash-disbursement/advances-to-suppliers',
  version: '1',
})
export class AdvancesToSuppliersController {
  constructor(
    private readonly service: AdvancesToSuppliersService,
    private readonly copySourceService: AdvanceToSupplierCopySourceService,
  ) {}

  @Get('transaction-number')
  @ApiOperation({ summary: 'Suggest an Advances to Suppliers transaction number' })
  @ApiOkResponse({ description: 'Advances to Suppliers transaction number retrieved.', type: TransactionNumberSuggestionResponseDto })
  @ApiQuery({ name: 'branchUnitId', required: false, type: Number })
  suggestTransactionNumber(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId?: string) {
    return this.service.suggestTransactionNumber(user, branchUnitId);
  }

  @Get()
  @ApiOperation({ summary: 'List Advances to Suppliers records with pagination and filtering' })
  @ApiOkResponse({ type: AdvanceToSupplierListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetAdvanceToSupplierListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get('copy-from/candidates')
  @ApiOperation({ summary: 'List available Advances to Suppliers for voucher Copy From' })
  @ApiOkResponse({ description: 'Available Advances to Suppliers for Copy From.', type: AdvanceToSupplierCopyFromCandidatesResponseDto })
  findCopyFromCandidates(@CurrentUser() user: AuthUser, @Query() query: GetAdvanceToSupplierCopyFromCandidatesQueryDto) {
    return this.copySourceService.findCandidates(user, query);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get approval history for an Advances to Suppliers record' })
  @ApiOkResponse({ description: 'Advances to Suppliers approval history retrieved.' })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get audit trail for an Advances to Suppliers record' })
  @ApiOkResponse({ description: 'Advances to Suppliers audit trail retrieved.' })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.service.getAuditTrail(user, id, all === 'true');
  }

  @Post(':id/view')
  @ApiOperation({ summary: 'Record an Advances to Suppliers view' })
  @ApiOkResponse({ description: 'Advances to Suppliers view recorded.' })
  recordView(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('mode') mode?: string) {
    return this.service.recordView(user, id, mode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get Advances to Suppliers details by ID' })
  @ApiOkResponse({ type: AdvanceToSupplierResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new Advances to Suppliers record' })
  @ApiCreatedResponse({ type: AdvanceToSupplierResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateAdvanceToSupplierDto) {
    return this.service.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update an Advances to Suppliers record' })
  @ApiOkResponse({ type: AdvanceToSupplierResponseDto })
  updatePut(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateAdvanceToSupplierDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an existing Advances to Suppliers record' })
  @ApiOkResponse({ type: AdvanceToSupplierResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateAdvanceToSupplierDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update Advances to Suppliers status' })
  @ApiOkResponse({ type: AdvanceToSupplierResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateAdvanceToSupplierStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete an Advances to Suppliers record' })
  @ApiOkResponse({ description: 'Deleted successfully' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
