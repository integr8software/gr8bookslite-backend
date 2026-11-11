import { Body, Controller, Delete, Get, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../core/auth/guards/jwt-auth.guard';
import { CrmPipelineStagesService } from './crm-pipeline-stages.service';
import { CreatePipelineStageDto } from './dto/create-pipeline-stage.dto';
import {
  PipelineStageListResponseDto,
  PipelineStageResponseDto,
} from './dto/pipeline-stage-response.dto';
import { ReorderPipelineStagesDto } from './dto/reorder-pipeline-stages.dto';
import { UpdatePipelineStageDto } from './dto/update-pipeline-stage.dto';

@ApiTags('CRM Pipeline Stages')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'crm/pipeline-stages',
  version: '1',
})
export class CrmPipelineStagesController {
  constructor(private readonly service: CrmPipelineStagesService) {}

  @Get()
  @ApiOperation({ summary: 'List custom pipeline stages for company' })
  @ApiOkResponse({ type: PipelineStageListResponseDto })
  findAll(@CurrentUser() user: AuthUser) {
    return this.service.findAll(user);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a pipeline stage by ID' })
  @ApiOkResponse({ type: PipelineStageResponseDto })
  findById(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.findById(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new custom pipeline stage' })
  @ApiCreatedResponse({ type: PipelineStageResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePipelineStageDto) {
    return this.service.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a pipeline stage' })
  @ApiOkResponse({ type: PipelineStageResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdatePipelineStageDto) {
    return this.service.update(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Deactivate / delete a pipeline stage' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }

  @Put('reorder')
  @ApiOperation({ summary: 'Reorder pipeline stages sequence' })
  reorder(@CurrentUser() user: AuthUser, @Body() dto: ReorderPipelineStagesDto) {
    return this.service.reorder(user, dto);
  }
}
