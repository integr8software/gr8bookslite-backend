import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreatePcfRfFundDto } from './dto/create-pcf-rf-fund.dto';
import { GetPcfRfFundListQueryDto } from './dto/get-pcf-rf-fund-list-query.dto';
import { PcfRfFundListResponseDto, PcfRfFundResponseDto } from './dto/pcf-rf-fund-response.dto';
import { UpdatePcfRfFundDto, UpdatePcfRfFundStatusDto } from './dto/update-pcf-rf-fund.dto';
import { PcfRfFundService } from './pcf-rf-fund.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('PCF/RF Fund')
@Controller({ path: 'maintenance/financial-management/pcf-rf-funds', version: '1' })
export class PcfRfFundController {
  constructor(private readonly service: PcfRfFundService) {}

  @Get()
  @ApiOperation({ summary: 'List PCF/RF funds (filter by fund type and active status)' })
  @ApiOkResponse({ type: PcfRfFundListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetPcfRfFundListQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a PCF/RF fund' })
  @ApiOkResponse({ type: PcfRfFundResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a PCF/RF fund' })
  @ApiCreatedResponse({ type: PcfRfFundResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePcfRfFundDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a PCF/RF fund (the fund type cannot change)' })
  @ApiOkResponse({ type: PcfRfFundResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePcfRfFundDto) {
    return this.service.update(user, id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Activate or deactivate a PCF/RF fund' })
  @ApiOkResponse({ type: PcfRfFundResponseDto })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePcfRfFundStatusDto) {
    return this.service.updateStatus(user, id, dto);
  }
}
