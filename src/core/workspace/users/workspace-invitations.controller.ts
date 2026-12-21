import { Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { WorkspaceInvitationResponseDto, WorkspaceUserMessageResponseDto } from './dto/workspace-user-response.dto';
import { WorkspaceUsersService } from './workspace-users.service';

// The signed-in user's own company invitations, independent of their active company.
@ApiTags('Workspace Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({
  path: 'workspace/invitations',
  version: '1',
})
export class WorkspaceInvitationsController {
  constructor(private readonly workspaceUsersService: WorkspaceUsersService) {}

  @Get()
  @ApiOperation({ summary: 'List my pending company invitations' })
  @ApiOkResponse({ type: [WorkspaceInvitationResponseDto] })
  findMine(@CurrentUser() user: AuthUser) {
    return this.workspaceUsersService.findMyInvitations(user);
  }

  @Post(':companyId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept a company invitation' })
  @ApiOkResponse({ type: WorkspaceUserMessageResponseDto })
  accept(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.workspaceUsersService.acceptInvitation(user, companyId);
  }

  @Post(':companyId/decline')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Decline a company invitation' })
  @ApiOkResponse({ type: WorkspaceUserMessageResponseDto })
  decline(@CurrentUser() user: AuthUser, @Param('companyId', ParseIntPipe) companyId: number) {
    return this.workspaceUsersService.declineInvitation(user, companyId);
  }
}
