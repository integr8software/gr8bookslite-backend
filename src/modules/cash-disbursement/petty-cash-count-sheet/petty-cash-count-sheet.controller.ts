import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CreatePettyCashCountSheetDto } from './dto/create-petty-cash-count-sheet.dto';
import { GetPettyCashCountSheetListQueryDto } from './dto/get-petty-cash-count-sheet-list-query.dto';
import { UpdatePettyCashCountSheetDto } from './dto/update-petty-cash-count-sheet.dto';
import { PettyCashCountSheetService } from './petty-cash-count-sheet.service';

@ApiTags('Petty Cash Count Sheet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'cash-disbursement/petty-cash-count-sheet',
  version: '1',
})
export class PettyCashCountSheetController {
  constructor(private readonly service: PettyCashCountSheetService) {}

  @Get('sheet-number')
  @ApiOperation({ summary: 'Suggest a Petty Cash Count Sheet sequence number' })
  @ApiQuery({ name: 'branchUnitId', required: false, type: Number })
  suggestSheetNumber(@CurrentUser() user: AuthUser, @Query('branchUnitId') branchUnitId?: number) {
    return this.service.suggestSheetNumber(user, branchUnitId);
  }

  @Get('default-bank')
  @ApiOperation({ summary: 'Get configured Default Bank from Bank Masterfile' })
  getDefaultBank(@CurrentUser() user: AuthUser) {
    return this.service.getDefaultBank(user);
  }

  @Get('unreimbursed-pcvs')
  @ApiOperation({ summary: 'List unreimbursed PCVs for selection with checkboxes' })
  @ApiQuery({ name: 'search', required: false, type: String })
  findUnreimbursedPcvs(@CurrentUser() user: AuthUser, @Query('search') search?: string) {
    return this.service.findUnreimbursedPcvs(user, search);
  }

  @Get()
  @ApiOperation({ summary: 'List Petty Cash Count Sheets with pagination and filters' })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetPettyCashCountSheetListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single Petty Cash Count Sheet' })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new Petty Cash Count Sheet' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePettyCashCountSheetDto) {
    return this.service.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update an existing Petty Cash Count Sheet' })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePettyCashCountSheetDto) {
    return this.service.update(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a Petty Cash Count Sheet' })
  delete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.delete(user, id);
  }
}
