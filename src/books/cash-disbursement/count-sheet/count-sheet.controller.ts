import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CreateCountSheetDto } from './dto/create-count-sheet.dto';
import { GetCountSheetListQueryDto } from './dto/get-count-sheet-list-query.dto';
import { UpdateCountSheetDto } from './dto/update-count-sheet.dto';
import {
  CountSheetDefaultBankResponseDto,
  CountSheetDeleteResponseDto,
  CountSheetListResponseDto,
  CountSheetResponseDto,
  CountSheetSuggestionResponseDto,
  CountSheetVoucherCandidatesResponseDto,
} from './dto/count-sheet-response.dto';
import { CountSheetService } from './count-sheet.service';

@ApiTags('Count Sheet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'cash-disbursement/count-sheet',
  version: '1',
})
export class CountSheetController {
  constructor(private readonly service: CountSheetService) {}

  @Get('sheet-number')
  @ApiOperation({ summary: 'Suggest a Count Sheet sequence number' })
  @ApiOkResponse({ type: CountSheetSuggestionResponseDto })
  @ApiQuery({ name: 'branchUnitId', required: false, type: Number })
  suggestSheetNumber(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId?: number) {
    return this.service.suggestSheetNumber(user, branchUnitId);
  }

  @Get('default-bank')
  @ApiOperation({ summary: 'Get configured Default Bank from Bank Masterfile' })
  @ApiOkResponse({ type: CountSheetDefaultBankResponseDto })
  getDefaultBank(@CurrentUser() user: AuthUser) {
    return this.service.getDefaultBank(user);
  }

  @Get('unreimbursed-pcvs')
  @ApiOperation({ summary: 'List unreimbursed PCVs for selection with checkboxes' })
  @ApiOkResponse({ type: CountSheetVoucherCandidatesResponseDto })
  @ApiQuery({ name: 'search', required: false, type: String })
  findUnreimbursedPcvs(@CurrentUser() user: AuthUser, @Query('search') search?: string) {
    return this.service.findUnreimbursedPcvs(user, search);
  }

  @Get('unreimbursed-revolving-funds')
  @ApiOperation({ summary: 'List unreplenished Revolving Funds for a Count Sheet' })
  @ApiOkResponse({ type: CountSheetVoucherCandidatesResponseDto })
  @ApiQuery({ name: 'search', required: false, type: String })
  findUnreimbursedRevolvingFunds(@CurrentUser() user: AuthUser, @Query('search') search?: string) {
    return this.service.findUnreimbursedRevolvingFunds(user, search);
  }

  @Get()
  @ApiOperation({ summary: 'List Count Sheets with pagination and filters' })
  @ApiOkResponse({ type: CountSheetListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetCountSheetListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single Count Sheet' })
  @ApiOkResponse({ type: CountSheetResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new Count Sheet' })
  @ApiCreatedResponse({ type: CountSheetResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCountSheetDto) {
    return this.service.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update an existing Count Sheet' })
  @ApiOkResponse({ type: CountSheetResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateCountSheetDto) {
    return this.service.update(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a Count Sheet' })
  @ApiOkResponse({ type: CountSheetDeleteResponseDto })
  delete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.delete(user, id);
  }
}
