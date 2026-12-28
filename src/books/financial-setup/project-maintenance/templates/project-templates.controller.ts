import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../../core/auth/guards/jwt-auth.guard';
import { CreateProjectTemplateDto } from './dto/create-project-template.dto';
import { DeleteProjectTemplateResponseDto, ProjectTemplateListResponseDto, SaveProjectTemplateResponseDto } from './dto/project-template-response.dto';
import { UpdateProjectTemplateDto } from './dto/update-project-template.dto';
import { ProjectTemplatesService } from './project-templates.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Project Templates')
@Controller({ path: 'financial-setup/project-templates', version: '1' })
export class ProjectTemplatesController {
  constructor(private readonly projectTemplatesService: ProjectTemplatesService) {}

  @Get()
  @ApiOperation({ summary: 'Get all project templates of the active company' })
  @ApiOkResponse({ type: ProjectTemplateListResponseDto })
  findAll(@CurrentUser() user: AuthUser) {
    return this.projectTemplatesService.findAll(user);
  }

  @Post()
  @ApiOperation({ summary: 'Create a project template' })
  @ApiCreatedResponse({ type: SaveProjectTemplateResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateProjectTemplateDto) {
    return this.projectTemplatesService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a project template' })
  @ApiOkResponse({ type: SaveProjectTemplateResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateProjectTemplateDto) {
    return this.projectTemplatesService.update(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Permanently delete a project template' })
  @ApiOkResponse({ type: DeleteProjectTemplateResponseDto })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.projectTemplatesService.remove(user, id);
  }
}
