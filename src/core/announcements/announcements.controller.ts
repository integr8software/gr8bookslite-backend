import { Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AnnouncementsService } from './announcements.service';
import { ActiveAnnouncementsResponseDto, AnnouncementMessageResponseDto } from './dto/active-announcement-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Announcements')
@Controller({ path: 'announcements', version: '1' })
export class AnnouncementsController {
  constructor(private readonly announcementsService: AnnouncementsService) {}

  @Get('active')
  @ApiOperation({ summary: 'List announcements visible to the current user, newest first' })
  @ApiOkResponse({ type: ActiveAnnouncementsResponseDto })
  findActive(@CurrentUser() user: AuthUser) {
    return this.announcementsService.findActive(user);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark a visible announcement as read' })
  @ApiOkResponse({ type: AnnouncementMessageResponseDto })
  read(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.announcementsService.read(user, id);
  }

  @Patch(':id/acknowledge')
  @ApiOperation({ summary: 'Acknowledge a visible CRITICAL announcement (also marks it read)' })
  @ApiOkResponse({ type: AnnouncementMessageResponseDto })
  acknowledge(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.announcementsService.acknowledge(user, id);
  }
}
