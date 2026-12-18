import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CreateProjectMaintenanceDto } from './dto/create-project-maintenance.dto';
import { AnalyzeProjectImportDto, AnalyzeProjectImportResponseDto } from './dto/analyze-project-import.dto';
import { GetProjectMaintenanceListQueryDto } from './dto/get-project-maintenance-list-query.dto';
import {
  ProjectMaintenanceContainerResponseDto,
  ProjectMaintenanceListResponseDto,
  ProjectMaintenanceNextCodeResponseDto,
  ProjectMaintenanceOptionsResponseDto,
  SaveProjectMaintenanceResponseDto,
} from './dto/project-maintenance-response.dto';
import { ProjectMaintenanceLookupService } from './lookups/project-maintenance-lookup.service';
import { UpdateProjectMaintenanceDto } from './dto/update-project-maintenance.dto';
import { ProjectMaintenanceService } from './project-maintenance.service';
import { ProjectImportAnalysisService } from './project-import-analysis.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Project Maintenance')
@Controller({
  path: 'financial-setup/project-maintenance',
  version: '1',
})
export class ProjectMaintenanceController {
  constructor(
    private readonly projectMaintenanceService: ProjectMaintenanceService,
    private readonly projectMaintenanceLookupService: ProjectMaintenanceLookupService,
    private readonly projectImportAnalysisService: ProjectImportAnalysisService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of project records' })
  @ApiOkResponse({ type: ProjectMaintenanceListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetProjectMaintenanceListQueryDto) {
    return this.projectMaintenanceService.findAll(user, query);
  }

  @Get('options')
  @ApiOperation({ summary: 'Get project options' })
  @ApiOkResponse({ type: ProjectMaintenanceOptionsResponseDto })
  findOptions(@CurrentUser() user: AuthUser, @Query() query: GetProjectMaintenanceListQueryDto) {
    return this.projectMaintenanceLookupService.findOptionsForCompanyUser(user, query);
  }

  @Get('next-code')
  @ApiOperation({ summary: 'Get the next automatic project code' })
  @ApiOkResponse({ type: ProjectMaintenanceNextCodeResponseDto })
  getNextCode(@CurrentUser() user: AuthUser) {
    return this.projectMaintenanceService.getNextCode(user);
  }

  @Post('import/analyze')
  @HttpCode(200)
  @ApiOperation({ summary: 'Suggest project import column mappings for review without saving rows' })
  @ApiOkResponse({ type: AnalyzeProjectImportResponseDto })
  analyzeImport(@CurrentUser() user: AuthUser, @Body() dto: AnalyzeProjectImportDto) {
    return this.projectImportAnalysisService.analyze(user, dto.headers);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get project details by ID' })
  @ApiOkResponse({ type: ProjectMaintenanceContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.projectMaintenanceService.findOne(user, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a project record' })
  @ApiCreatedResponse({ type: SaveProjectMaintenanceResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateProjectMaintenanceDto) {
    return this.projectMaintenanceService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a project record' })
  @ApiOkResponse({ type: SaveProjectMaintenanceResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateProjectMaintenanceDto) {
    return this.projectMaintenanceService.update(user, id, dto);
  }
}
