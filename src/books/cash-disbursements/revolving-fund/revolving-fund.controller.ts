import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ReleaseFundVoucherDto, UndoFundVoucherReleaseDto } from '../petty-cash-voucher/dto/fund-voucher-release.dto';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CreateRevolvingFundDto } from './dto/create-revolving-fund.dto';
import { RevolvingFundCopyFromCandidatesResponseDto } from './copy-from/dto/revolving-fund-copy-from-candidate.dto';
import { GetRevolvingFundCopyFromCandidatesQueryDto } from './copy-from/dto/get-revolving-fund-copy-from-candidates-query.dto';
import { GetRevolvingFundListQueryDto } from './dto/get-revolving-fund-list-query.dto';
import { RevolvingFundListResponseDto, RevolvingFundResponseDto } from './dto/revolving-fund-response.dto';
import { UpdateRevolvingFundDto } from './dto/update-revolving-fund.dto';
import { UpdateRevolvingFundStatusDto } from './dto/update-revolving-fund-status.dto';
import { RevolvingFundService } from './revolving-fund.service';

@ApiTags('Revolving Fund')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'cash-disbursements/revolving-fund',
  version: '1',
})
export class RevolvingFundController {
  constructor(private readonly service: RevolvingFundService) {}

  @Get()
  @ApiOperation({ summary: 'List Revolving Funds with pagination and filtering' })
  @ApiOkResponse({ type: RevolvingFundListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetRevolvingFundListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get('copy-from/candidates')
  @ApiOperation({ summary: 'List available Revolving Funds for replenishment Copy From' })
  @ApiOkResponse({ description: 'Available Revolving Funds for Copy From.', type: RevolvingFundCopyFromCandidatesResponseDto })
  findCopyFromCandidates(@CurrentUser() user: AuthUser, @Query() query: GetRevolvingFundCopyFromCandidatesQueryDto) {
    return this.service.findCopyFromCandidates(user, query);
  }

  @Get(':id/approval-history')
  @ApiOperation({ summary: 'Get approval history for a Revolving Fund' })
  @ApiOkResponse({ description: 'Revolving Fund approval history retrieved.' })
  getApprovalHistory(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.getApprovalHistory(user, id);
  }

  @Get(':id/audit-trail')
  @ApiOperation({ summary: 'Get Revolving Fund audit trail' })
  @ApiOkResponse({ description: 'Revolving Fund audit trail retrieved.' })
  getAuditTrail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('all') all?: string) {
    return this.service.getAuditTrail(user, id, all === 'true');
  }

  @Post(':id/view')
  @ApiOperation({ summary: 'Record a Revolving Fund view' })
  @ApiOkResponse({ description: 'Revolving Fund view recorded.' })
  recordView(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query('mode') mode?: string) {
    return this.service.recordView(user, id, mode);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get Revolving Fund details by ID' })
  @ApiOkResponse({ type: RevolvingFundResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new Revolving Fund' })
  @ApiCreatedResponse({ type: RevolvingFundResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRevolvingFundDto) {
    return this.service.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update existing revolving fund record' })
  @ApiOkResponse({ type: RevolvingFundResponseDto })
  updatePut(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateRevolvingFundDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an existing Revolving Fund' })
  @ApiOkResponse({ type: RevolvingFundResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateRevolvingFundDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/release')
  @ApiOperation({ summary: 'Release Cash: the custodian hands out the cash of an approved Revolving Fund' })
  @ApiOkResponse({ type: RevolvingFundResponseDto })
  release(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReleaseFundVoucherDto) {
    return this.service.release(user, id, dto);
  }

  @Patch(':id/release/undo')
  @ApiOperation({ summary: 'Undo a Release Cash entered by mistake (blocked once replenished)' })
  @ApiOkResponse({ type: RevolvingFundResponseDto })
  undoRelease(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UndoFundVoucherReleaseDto) {
    return this.service.undoRelease(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update status of a Revolving Fund' })
  @ApiOkResponse({ type: RevolvingFundResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateRevolvingFundStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft delete a Revolving Fund' })
  @ApiOkResponse({ description: 'Deleted successfully' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
