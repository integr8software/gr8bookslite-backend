import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { AddExistingWorkspaceUserDto } from './dto/add-existing-workspace-user.dto';
import { CreateWorkspaceUserDto } from './dto/create-workspace-user.dto';
import { UpdateWorkspaceUserDto } from './dto/update-workspace-user.dto';
import {
  WorkspaceAvailableEmployeePartiesResponseDto,
  WorkspaceUserCancelInvitationResponseDto,
  WorkspaceUserMessageResponseDto,
  WorkspaceUserResponseDto,
} from './dto/workspace-user-response.dto';
import { WorkspaceUsersService } from './workspace-users.service';

@ApiTags('Workspace Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'workspace/users',
  version: '1',
})
export class WorkspaceUsersController {
  constructor(private readonly workspaceUsersService: WorkspaceUsersService) {}

  @Get()
  @ApiOperation({ summary: 'List workspace users' })
  @ApiOkResponse({ type: [WorkspaceUserResponseDto] })
  findAll(@CurrentUser() user: AuthUser) {
    return this.workspaceUsersService.findAll(user);
  }

  @Get('available-parties/:companyId')
  @ApiOperation({ summary: 'List available employee parties for a company branch' })
  @ApiOkResponse({ type: WorkspaceAvailableEmployeePartiesResponseDto })
  findAvailableEmployeeParties(
    @CurrentUser() user: AuthUser,
    @Param('companyId', ParseIntPipe) companyId: number,
    @Query('branchUnitId', ParseIntPipe) branchUnitId: number,
  ) {
    return this.workspaceUsersService.findAvailableEmployeeParties(user, companyId, branchUnitId);
  }

  @Post()
  @ApiOperation({ summary: 'Create workspace user' })
  @ApiCreatedResponse({ type: WorkspaceUserResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateWorkspaceUserDto) {
    return this.workspaceUsersService.create(user, dto);
  }

  @Post('existing')
  @ApiOperation({ summary: 'Add an existing account to workspace companies' })
  @ApiCreatedResponse({ type: WorkspaceUserResponseDto })
  addExisting(@CurrentUser() user: AuthUser, @Body() dto: AddExistingWorkspaceUserDto) {
    return this.workspaceUsersService.addExisting(user, dto);
  }

  @Post(':userId/resend-invitation')
  @ApiOperation({ summary: 'Resend workspace user invitation' })
  @ApiCreatedResponse({ type: WorkspaceUserMessageResponseDto })
  resendInvitation(@CurrentUser() user: AuthUser, @Param('userId', ParseIntPipe) userId: number) {
    return this.workspaceUsersService.resendInvitation(user, userId);
  }

  @Delete(':userId/invitation')
  @ApiOperation({ summary: 'Cancel workspace user invitation' })
  @ApiOkResponse({ type: WorkspaceUserCancelInvitationResponseDto })
  cancelInvitation(@CurrentUser() user: AuthUser, @Param('userId', ParseIntPipe) userId: number) {
    return this.workspaceUsersService.cancelInvitation(user, userId);
  }

  @Patch(':userId')
  @ApiOperation({ summary: 'Update workspace user' })
  @ApiOkResponse({ type: WorkspaceUserResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('userId', ParseIntPipe) userId: number, @Body() dto: UpdateWorkspaceUserDto) {
    return this.workspaceUsersService.update(user, userId, dto);
  }
}
