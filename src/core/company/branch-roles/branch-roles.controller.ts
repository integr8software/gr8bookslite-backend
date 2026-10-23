import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { BranchRolesService } from './branch-roles.service';
import { CreateBranchRoleDto } from './dto/create-branch-role.dto';
import {
  BranchPermissionCatalogResponseDto,
  BranchRoleContainerResponseDto,
  BranchRoleListResponseDto,
  SaveBranchRoleResponseDto,
} from './dto/branch-role-response.dto';
import { UpdateBranchRoleStatusDto } from './dto/update-branch-role-status.dto';
import { UpdateBranchRoleDto } from './dto/update-branch-role.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Branch Roles')
@Controller({
  path: 'company/units/:unitId/roles',
  version: '1',
})
export class BranchRolesController {
  constructor(private readonly branchRolesService: BranchRolesService) {}

  @Get()
  @ApiOperation({ summary: 'List branch roles for a company unit' })
  @ApiOkResponse({ type: BranchRoleListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Param('unitId', ParseIntPipe) unitId: number) {
    return this.branchRolesService.findAll(user, unitId);
  }

  @Get('permission-catalog')
  @ApiOperation({ summary: 'Get branch permission catalog for a company unit' })
  @ApiOkResponse({ type: BranchPermissionCatalogResponseDto })
  getPermissionCatalog(@CurrentUser() user: AuthUser, @Param('unitId', ParseIntPipe) unitId: number) {
    return this.branchRolesService.getPermissionCatalog(user, unitId);
  }

  @Get(':roleId')
  @ApiOperation({ summary: 'Get a branch role by ID' })
  @ApiOkResponse({ type: BranchRoleContainerResponseDto })
  findOne(@CurrentUser() user: AuthUser, @Param('unitId', ParseIntPipe) unitId: number, @Param('roleId', ParseIntPipe) roleId: number) {
    return this.branchRolesService.findOne(user, unitId, roleId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a branch role' })
  @ApiCreatedResponse({ type: SaveBranchRoleResponseDto })
  create(@CurrentUser() user: AuthUser, @Param('unitId', ParseIntPipe) unitId: number, @Body() dto: CreateBranchRoleDto) {
    return this.branchRolesService.create(user, unitId, dto);
  }

  @Patch(':roleId')
  @ApiOperation({ summary: 'Update a branch role' })
  @ApiOkResponse({ type: SaveBranchRoleResponseDto })
  update(
    @CurrentUser() user: AuthUser,
    @Param('unitId', ParseIntPipe) unitId: number,
    @Param('roleId', ParseIntPipe) roleId: number,
    @Body() dto: UpdateBranchRoleDto,
  ) {
    return this.branchRolesService.update(user, unitId, roleId, dto);
  }

  @Patch(':roleId/status')
  @ApiOperation({ summary: 'Update a branch role status' })
  @ApiOkResponse({ type: SaveBranchRoleResponseDto })
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Param('unitId', ParseIntPipe) unitId: number,
    @Param('roleId', ParseIntPipe) roleId: number,
    @Body() dto: UpdateBranchRoleStatusDto,
  ) {
    return this.branchRolesService.updateStatus(user, unitId, roleId, dto);
  }
}
