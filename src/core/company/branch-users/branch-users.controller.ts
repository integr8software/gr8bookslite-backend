import { Body, Controller, Get, Param, ParseIntPipe, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { BranchUsersService } from './branch-users.service';
import { BranchUserListResponseDto, BranchUserResponseDto, BranchUserRolesResponseDto } from './dto/branch-user-response.dto';
import { UpdateBranchUserRoleDto } from './dto/update-branch-user-role.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Branch Users')
@Controller({
  path: 'company/units/:unitId/users',
  version: '1',
})
export class BranchUsersController {
  constructor(private readonly branchUsersService: BranchUsersService) {}

  @Get()
  @ApiOperation({ summary: 'List users assigned to a company unit' })
  @ApiOkResponse({ type: BranchUserListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Param('unitId', ParseIntPipe) unitId: number) {
    return this.branchUsersService.findAll(user, unitId);
  }

  @Get('roles')
  @ApiOperation({ summary: 'List assignable roles for a company unit' })
  @ApiOkResponse({ type: BranchUserRolesResponseDto })
  findAssignableRoles(@CurrentUser() user: AuthUser, @Param('unitId', ParseIntPipe) unitId: number) {
    return this.branchUsersService.findAssignableRoles(user, unitId);
  }

  @Patch(':userId/role')
  @ApiOperation({ summary: 'Update a user role in a company unit' })
  @ApiOkResponse({ type: BranchUserResponseDto })
  updateRole(
    @CurrentUser() user: AuthUser,
    @Param('unitId', ParseIntPipe) unitId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: UpdateBranchUserRoleDto,
  ) {
    return this.branchUsersService.updateRole(user, unitId, userId, dto);
  }
}
