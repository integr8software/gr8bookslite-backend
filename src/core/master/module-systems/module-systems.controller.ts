import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AppRole } from '../../../common/enums/app-role.enum';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import {
  ListAvailableModulesQueryDto,
  SaveModuleSystemModulesDto,
  SaveModuleSystemSidebarDto,
  UpdateModuleSystemStatusDto,
  UpsertModuleSystemDto,
} from './dto/module-system.dto';
import { ModuleSystemsService } from './module-systems.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
@ApiTags('Module Systems')
@Roles(AppRole.SUPER_ADMIN)
@Controller({
  path: 'master/module-systems',
  version: '1',
})
export class ModuleSystemsController {
  constructor(private readonly moduleSystemsService: ModuleSystemsService) {}

  @Get()
  @ApiOperation({ summary: 'List module systems' })
  @ApiOkResponse({ description: 'Module systems retrieved.' })
  listSystems() {
    return this.moduleSystemsService.listSystems();
  }

  @Get('modules')
  @ApiOperation({ summary: 'List available modules for module systems' })
  @ApiOkResponse({ description: 'Available modules retrieved.' })
  listAvailableModules(@Query() query?: ListAvailableModulesQueryDto) {
    return this.moduleSystemsService.listAvailableModules(query?.system);
  }

  @Post()
  @ApiOperation({ summary: 'Create a module system' })
  @ApiCreatedResponse({ description: 'Module system created.' })
  createSystem(@Body() dto: UpsertModuleSystemDto) {
    return this.moduleSystemsService.createSystem(dto);
  }

  @Get(':systemId')
  @ApiOperation({ summary: 'Get a module system by ID' })
  @ApiOkResponse({ description: 'Module system retrieved.' })
  getSystem(@Param('systemId', ParseIntPipe) systemId: number) {
    return this.moduleSystemsService.getSystem(systemId);
  }

  @Patch(':systemId')
  @ApiOperation({ summary: 'Update a module system' })
  @ApiOkResponse({ description: 'Module system updated.' })
  updateSystem(@Param('systemId', ParseIntPipe) systemId: number, @Body() dto: UpsertModuleSystemDto) {
    return this.moduleSystemsService.updateSystem(systemId, dto);
  }

  @Patch(':systemId/status')
  @ApiOperation({ summary: 'Update a module system status' })
  @ApiOkResponse({ description: 'Module system status updated.' })
  updateStatus(@Param('systemId', ParseIntPipe) systemId: number, @Body() dto: UpdateModuleSystemStatusDto) {
    return this.moduleSystemsService.updateStatus(systemId, dto);
  }

  @Put(':systemId/modules')
  @ApiOperation({ summary: 'Save modules assigned to a module system' })
  @ApiOkResponse({ description: 'Module system modules saved.' })
  saveModules(@Param('systemId', ParseIntPipe) systemId: number, @Body() dto: SaveModuleSystemModulesDto) {
    return this.moduleSystemsService.saveModules(systemId, dto);
  }

  @Get(':systemId/sidebar')
  @ApiOperation({ summary: 'Get sidebar tree for a module system' })
  @ApiOkResponse({ description: 'Module system sidebar retrieved.' })
  getSidebar(@Param('systemId', ParseIntPipe) systemId: number) {
    return this.moduleSystemsService.getSidebar(systemId);
  }

  @Put(':systemId/sidebar')
  @ApiOperation({ summary: 'Save sidebar tree for a module system' })
  @ApiOkResponse({ description: 'Module system sidebar saved.' })
  saveSidebar(@Param('systemId', ParseIntPipe) systemId: number, @Body() dto: SaveModuleSystemSidebarDto) {
    return this.moduleSystemsService.saveSidebar(systemId, dto);
  }
}
