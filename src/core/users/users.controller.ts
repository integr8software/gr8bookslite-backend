import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AppRole } from '../../common/enums/app-role.enum';
import { PermissionAction } from '../../common/enums/permission-action.enum';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateOwnProfileDto } from './dto/update-own-profile.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import type { UploadedAvatarFile } from './types/uploaded-avatar-file.type';
import { UsersService } from './users.service';

const UsersPermissionCode = 'U';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Controller({
  path: 'users',
  version: '1',
})
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Roles(AppRole.SUPER_ADMIN, AppRole.ADMIN)
  @Permissions({
    permission: UsersPermissionCode,
    action: PermissionAction.VIEW,
  })
  @Get()
  @ApiOperation({ summary: 'List all users' })
  @ApiOkResponse({ description: 'Users listed.' })
  findAll(@CurrentUser() user: AuthUser) {
    return this.usersService.findAll(user);
  }

  @Roles(AppRole.SUPER_ADMIN)
  @Post()
  @ApiOperation({ summary: 'Create user' })
  @ApiCreatedResponse({ description: 'User created.' })
  create(@Body() dto: CreateUserDto) {
    return this.usersService.create(dto);
  }

  @Patch('me')
  @ApiOperation({ summary: 'Update current user profile' })
  @ApiOkResponse({ description: 'Profile updated.' })
  updateMe(@CurrentUser() user: AuthUser, @Body() dto: UpdateOwnProfileDto) {
    return this.usersService.updateOwnProfile(user.id, dto);
  }

  @Post('me/avatar')
  @ApiOperation({ summary: 'Upload current user avatar' })
  @ApiCreatedResponse({ description: 'Avatar uploaded.' })
  @UseInterceptors(FileInterceptor('avatar'))
  uploadAvatar(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedAvatarFile | undefined) {
    return this.usersService.uploadOwnAvatar(user.id, file);
  }

  @Delete('me/avatar')
  @ApiOperation({ summary: 'Remove current user avatar' })
  @ApiOkResponse({ description: 'Avatar removed.' })
  removeAvatar(@CurrentUser() user: AuthUser) {
    return this.usersService.removeOwnAvatar(user.id);
  }

  @Roles(AppRole.SUPER_ADMIN, AppRole.ADMIN)
  @Permissions({
    permission: UsersPermissionCode,
    action: PermissionAction.VIEW,
  })
  @Get(':id')
  @ApiOperation({ summary: 'Get user by ID' })
  @ApiOkResponse({ description: 'User retrieved.' })
  findOne(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.usersService.findById(id, user);
  }

  @Roles(AppRole.SUPER_ADMIN)
  @Patch(':id')
  @ApiOperation({ summary: 'Update user by ID' })
  @ApiOkResponse({ description: 'User updated.' })
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateUserDto) {
    return this.usersService.update(id, dto);
  }

  @Roles(AppRole.SUPER_ADMIN)
  @Delete(':id')
  @ApiOperation({ summary: 'Remove user by ID' })
  @ApiOkResponse({ description: 'User removed.' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.remove(id);
  }
}
