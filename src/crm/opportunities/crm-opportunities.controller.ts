import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { CrmOpportunitiesService } from './crm-opportunities.service';
import { CreateOpportunityDto } from './dto/create-opportunity.dto';
import { GetOpportunitiesQueryDto } from './dto/get-opportunities-query.dto';
import { OpportunityListResponseDto, OpportunityResponseDto } from './dto/opportunity-response.dto';
import { UpdateOpportunityDto } from './dto/update-opportunity.dto';

@ApiTags('CRM Opportunities')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'crm/opportunities',
  version: '1',
})
export class CrmOpportunitiesController {
  constructor(private readonly service: CrmOpportunitiesService) {}

  @Get()
  @ApiOperation({ summary: 'List CRM opportunities with pagination and filtering' })
  @ApiOkResponse({ type: OpportunityListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetOpportunitiesQueryDto) {
    return this.service.findAll(user, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a CRM opportunity by ID' })
  @ApiOkResponse({ type: OpportunityResponseDto })
  findById(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findById(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new CRM opportunity' })
  @ApiCreatedResponse({ type: OpportunityResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOpportunityDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an existing CRM opportunity' })
  @ApiOkResponse({ type: OpportunityResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateOpportunityDto) {
    return this.service.update(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Archive a CRM opportunity' })
  @ApiOkResponse({ description: 'Opportunity archived successfully.' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}
