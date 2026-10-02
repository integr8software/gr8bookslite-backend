import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AppRole } from '../../../common/enums/app-role.enum';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import {
  CreateMasterDefaultRoleDto,
  QueryMasterDefaultRolesDto,
  UpdateMasterDefaultRoleDto,
  UpdateMasterDefaultRoleStatusDto,
} from './dto/master-default-role.dto';
import { MasterDefaultRolesService } from './master-default-roles.service';

@ApiTags('Master Default Roles')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(AppRole.SUPER_ADMIN)
@Controller({
  path: 'master/default-roles',
  version: '1',
})
export class MasterDefaultRolesController {
  constructor(private readonly masterDefaultRolesService: MasterDefaultRolesService) {}

  @Get()
  @ApiOperation({ summary: 'List all master default roles' })
  listDefaultRoles(@Query() query: QueryMasterDefaultRolesDto) {
    return this.masterDefaultRolesService.listDefaultRoles(query);
  }

  @Get('context')
  @ApiOperation({ summary: 'Get context data (systems, modules, companies) for default role forms' })
  getContext() {
    return this.masterDefaultRolesService.getContext();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get default role by ID' })
  getDefaultRole(@Param('id', ParseIntPipe) id: number) {
    return this.masterDefaultRolesService.getDefaultRole(id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new default role' })
  createDefaultRole(@Body() dto: CreateMasterDefaultRoleDto) {
    return this.masterDefaultRolesService.createDefaultRole(dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update default role' })
  updateDefaultRole(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMasterDefaultRoleDto,
  ) {
    return this.masterDefaultRolesService.updateDefaultRole(id, dto);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update default role status (active/inactive)' })
  updateStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMasterDefaultRoleStatusDto,
  ) {
    return this.masterDefaultRolesService.updateStatus(id, dto);
  }

  @Post(':id/propagate')
  @ApiOperation({ summary: 'Propagate default role to applicable companies' })
  propagateRole(@Param('id', ParseIntPipe) id: number) {
    return this.masterDefaultRolesService.propagateRole(id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete default role' })
  deleteDefaultRole(@Param('id', ParseIntPipe) id: number) {
    return this.masterDefaultRolesService.deleteDefaultRole(id);
  }
}
