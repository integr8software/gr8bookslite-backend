import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CreateCompanyUnitDto } from './dto/create-company-unit.dto';
import { CreateWorkspaceCompanyDto } from './dto/create-workspace-company.dto';
import { UpdateCompanyUnitDto } from './dto/update-company-unit.dto';
import { UpdateWorkspaceCompanyDto } from './dto/update-workspace-company.dto';
import {
  WorkspaceCompanyLogoUploadResponseDto,
  WorkspaceCompanyManagementSummaryResponseDto,
  WorkspaceCompanyResponseDto,
  WorkspaceCompanyTemporaryLogoResponseDto,
  WorkspaceCompanyUnitResponseDto,
} from './dto/workspace-company-response.dto';
import type { UploadedCompanyLogoFile } from './types/uploaded-company-logo-file.type';
import { WorkspaceCompaniesService } from './workspace-companies.service';

@ApiTags('Workspace Companies')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'workspace/companies',
  version: '1',
})
export class WorkspaceCompaniesController {
  constructor(private readonly workspaceCompaniesService: WorkspaceCompaniesService) {}

  @Get()
  @ApiOperation({ summary: 'List workspace companies' })
  @ApiOkResponse({ type: [WorkspaceCompanyResponseDto] })
  findAll(@CurrentUser() user: AuthUser) {
    return this.workspaceCompaniesService.findAll(user);
  }

  @Get('management-summary')
  @ApiOperation({ summary: 'Get workspace company management summary' })
  @ApiOkResponse({ type: WorkspaceCompanyManagementSummaryResponseDto })
  getManagementSummary(@CurrentUser() user: AuthUser, @Query('includeUsers') includeUsers?: string) {
    return this.workspaceCompaniesService.getManagementSummary(user, includeUsers !== 'false');
  }

  @Post()
  @ApiOperation({ summary: 'Create workspace company' })
  @ApiCreatedResponse({ type: WorkspaceCompanyResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateWorkspaceCompanyDto) {
    return this.workspaceCompaniesService.create(user, dto);
  }

  @Get(':companyId')
  @ApiOperation({ summary: 'Get workspace company by ID' })
  @ApiOkResponse({ type: WorkspaceCompanyResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.workspaceCompaniesService.findOne(user, companyId);
  }

  @Patch(':companyId')
  @ApiOperation({ summary: 'Update workspace company by ID' })
  @ApiOkResponse({ type: WorkspaceCompanyResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Body() dto: UpdateWorkspaceCompanyDto) {
    return this.workspaceCompaniesService.update(user, companyId, dto);
  }

  @Post(['temporary-logo', 'logo/temporary'])
  @ApiOperation({ summary: 'Upload temporary company logo' })
  @UseInterceptors(FileInterceptor('logo'))
  @ApiCreatedResponse({ type: WorkspaceCompanyTemporaryLogoResponseDto })
  uploadTemporaryLogo(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedCompanyLogoFile | undefined) {
    return this.workspaceCompaniesService.uploadTemporaryLogo(user, file);
  }

  @Post(':companyId/logo')
  @ApiOperation({ summary: 'Upload company logo' })
  @UseInterceptors(FileInterceptor('logo'))
  @ApiCreatedResponse({ type: WorkspaceCompanyLogoUploadResponseDto })
  uploadLogo(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @UploadedFile() file: UploadedCompanyLogoFile | undefined) {
    return this.workspaceCompaniesService.uploadLogo(user, companyId, file);
  }

  @Delete(':companyId')
  @ApiOperation({ summary: 'Deactivate workspace company' })
  @ApiOkResponse({ type: WorkspaceCompanyResponseDto })
  deactivate(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.workspaceCompaniesService.deactivate(user, companyId);
  }

  @Get(':companyId/units')
  @ApiOperation({ summary: 'List company units' })
  @ApiOkResponse({ type: [WorkspaceCompanyUnitResponseDto] })
  findUnits(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.workspaceCompaniesService.findUnits(user, companyId);
  }

  @Post(':companyId/units')
  @ApiOperation({ summary: 'Create company unit' })
  @ApiCreatedResponse({ type: WorkspaceCompanyUnitResponseDto })
  createUnit(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number, @Body() dto: CreateCompanyUnitDto) {
    return this.workspaceCompaniesService.createUnit(user, companyId, dto);
  }

  @Patch('units/:unitId')
  @ApiOperation({ summary: 'Update company unit' })
  @ApiOkResponse({ type: WorkspaceCompanyUnitResponseDto })
  updateUnit(@CurrentUser() user: AuthUser, @Param('unitId', ParseIntPipe) unitId: number, @Body() dto: UpdateCompanyUnitDto) {
    return this.workspaceCompaniesService.updateUnit(user, unitId, dto);
  }

  @Delete('units/:unitId')
  @ApiOperation({ summary: 'Deactivate company unit' })
  @ApiOkResponse({ type: WorkspaceCompanyUnitResponseDto })
  deactivateUnit(@CurrentUser() user: AuthUser, @Param('unitId', ParseIntPipe) unitId: number) {
    return this.workspaceCompaniesService.deactivateUnit(user, unitId);
  }
}
