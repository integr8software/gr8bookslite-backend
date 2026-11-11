import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { CrmLeadsService } from './crm-leads.service';
import { BulkCreateLeadsDto, BulkCreateLeadsResponseDto } from './dto/bulk-create-leads.dto';
import { ConvertLeadDto } from './dto/convert-lead.dto';
import { ConvertLeadResponseDto } from './dto/convert-lead-response.dto';
import { CreateLeadDto } from './dto/create-lead.dto';
import { GetLeadsQueryDto } from './dto/get-leads-query.dto';
import { LeadListResponseDto, LeadResponseDto } from './dto/lead-response.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';

@ApiTags('CRM Leads')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'crm/leads',
  version: '1',
})
export class CrmLeadsController {
  constructor(private readonly service: CrmLeadsService) {}

  @Get()
  @ApiOperation({ summary: 'List CRM leads with pagination and filtering' })
  @ApiOkResponse({ type: LeadListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetLeadsQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a CRM lead by ID' })
  @ApiOkResponse({ type: LeadResponseDto })
  findById(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findById(user, id);
  }

  @Post('bulk')
  @ApiOperation({ summary: 'Bulk create CRM leads from file import' })
  @ApiCreatedResponse({ type: BulkCreateLeadsResponseDto })
  bulkCreate(@CurrentUser() user: AuthUser, @Body() dto: BulkCreateLeadsDto) {
    return this.service.bulkCreate(user, dto);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new CRM lead' })
  @ApiCreatedResponse({ type: LeadResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateLeadDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an existing CRM lead' })
  @ApiOkResponse({ type: LeadResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateLeadDto) {
    return this.service.update(user, id, dto);
  }

  @Post(':id/convert')
  @ApiOperation({ summary: 'Convert a qualified lead into a sales opportunity deal' })
  @ApiOkResponse({ type: ConvertLeadResponseDto })
  convertLead(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ConvertLeadDto,
  ) {
    return this.service.convertLead(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Archive a CRM lead' })
  @ApiOkResponse({ description: 'Lead archived successfully.' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
