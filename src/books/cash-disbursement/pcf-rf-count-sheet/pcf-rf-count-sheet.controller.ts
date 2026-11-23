import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CreatePcfRfCountSheetDto } from './dto/create-pcf-rf-count-sheet.dto';
import { GetPcfRfCountSheetListQueryDto } from './dto/get-pcf-rf-count-sheet-list-query.dto';
import { GetPcfRfCountSheetDuplicatesQueryDto, UpdatePcfRfCountSheetDto, UpdatePcfRfCountSheetStatusDto } from './dto/update-pcf-rf-count-sheet.dto';
import {
  PcfRfCountSheetCustodianDefaultResponseDto,
  PcfRfCountSheetDeleteResponseDto,
  PcfRfCountSheetDuplicatesResponseDto,
  PcfRfCountSheetListResponseDto,
  PcfRfCountSheetResponseDto,
  PcfRfCountSheetSuggestionResponseDto,
  PcfRfOutstandingVouchersResponseDto,
  PcfRfUnreleasedChecksResponseDto,
} from './dto/pcf-rf-count-sheet-response.dto';
import { PcfRfCountSheetService } from './pcf-rf-count-sheet.service';

@ApiTags('PCF/RF Count Sheet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'cash-disbursement/pcf-rf-count-sheet', version: '1' })
export class PcfRfCountSheetController {
  constructor(private readonly service: PcfRfCountSheetService) {}

  @Get('sheet-number')
  @ApiOperation({ summary: 'Suggest a PCF/RF Count Sheet sequence number (PCCS for petty cash, RFCS for revolving fund)' })
  @ApiOkResponse({ type: PcfRfCountSheetSuggestionResponseDto })
  @ApiQuery({ name: 'fundType', required: true, enum: ['PETTY_CASH', 'REVOLVING_FUND'] })
  @ApiQuery({ name: 'branchUnitId', required: false, type: Number })
  suggestSheetNumber(@CurrentUser() user: AuthUser, @Query('fundType') fundType: string, @Query('branchUnitId') branchUnitId?: number) {
    return this.service.suggestSheetNumber(user, fundType, branchUnitId);
  }

  @Get('custodian-default')
  @ApiOperation({ summary: 'Default custodian: the employee party linked to the logged-in user' })
  @ApiOkResponse({ type: PcfRfCountSheetCustodianDefaultResponseDto })
  getCustodianDefault(@CurrentUser() user: AuthUser) {
    return this.service.getCustodianDefault(user);
  }

  @Get('unreleased-checks')
  @ApiOperation({ summary: 'Unreleased checks on Posted/Closed Disbursement Vouchers payable to the custodian' })
  @ApiOkResponse({ type: PcfRfUnreleasedChecksResponseDto })
  @ApiQuery({ name: 'custodianPartyId', required: true, type: String })
  findUnreleasedChecks(@CurrentUser() user: AuthUser, @Query('custodianPartyId') custodianPartyId: string) {
    return this.service.findUnreleasedChecks(user, custodianPartyId);
  }

  @Get('outstanding-vouchers')
  @ApiOperation({ summary: 'Approved PCVs (petty cash) or RFs (revolving fund) of the custodian not held by a valid replenishment' })
  @ApiOkResponse({ type: PcfRfOutstandingVouchersResponseDto })
  @ApiQuery({ name: 'fundType', required: true, enum: ['PETTY_CASH', 'REVOLVING_FUND'] })
  @ApiQuery({ name: 'custodianPartyId', required: true, type: String })
  findOutstandingVouchers(@CurrentUser() user: AuthUser, @Query('fundType') fundType: string, @Query('custodianPartyId') custodianPartyId: string) {
    return this.service.findOutstandingVouchers(user, fundType, custodianPartyId);
  }

  @Get('duplicates')
  @ApiOperation({ summary: 'Submitted (For Approval or Saved) count sheets of the same fund type, custodian and count date, for a warning' })
  @ApiOkResponse({ type: PcfRfCountSheetDuplicatesResponseDto })
  findDuplicates(@CurrentUser() user: AuthUser, @Query() query: GetPcfRfCountSheetDuplicatesQueryDto) {
    return this.service.findDuplicates(user, query);
  }

  @Get()
  @ApiOperation({ summary: 'List PCF/RF Count Sheets with pagination and filters' })
  @ApiOkResponse({ type: PcfRfCountSheetListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetPcfRfCountSheetListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single PCF/RF Count Sheet' })
  @ApiOkResponse({ type: PcfRfCountSheetResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a PCF/RF Count Sheet (unreleased checks and outstanding vouchers are pulled by the server)' })
  @ApiCreatedResponse({ type: PcfRfCountSheetResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePcfRfCountSheetDto) {
    return this.service.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({
    summary: 'Update a Draft or Disapproved PCF/RF Count Sheet. Every save re-pulls checks and vouchers; status FOR_APPROVAL submits it.',
  })
  @ApiOkResponse({ type: PcfRfCountSheetResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePcfRfCountSheetDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Recall to Draft, cancel or uncancel a PCF/RF Count Sheet. Approve and disapprove are done in Approval Management.' })
  @ApiOkResponse({ type: PcfRfCountSheetResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePcfRfCountSheetStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a Draft PCF/RF Count Sheet' })
  @ApiOkResponse({ type: PcfRfCountSheetDeleteResponseDto })
  delete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.delete(user, id);
  }
}
