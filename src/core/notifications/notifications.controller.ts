import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { GetNotificationsQueryDto } from './dto/get-notifications-query.dto';
import { MarkNotificationsReadDto } from './dto/mark-notifications-read.dto';
import { MarkAllNotificationsReadResponseDto, MarkNotificationReadResponseDto, NotificationsListResponseDto } from './dto/notification-response.dto';
import { NotificationsService } from './notifications.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Notifications')
@Controller({
  path: 'notifications',
  version: '1',
})
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @SkipThrottle()
  @ApiOperation({ summary: 'List notifications for the authenticated user' })
  @ApiOkResponse({ type: NotificationsListResponseDto })
  findAll(@CurrentUser() user: AuthUser, @Query() query: GetNotificationsQueryDto) {
    return this.notificationsService.findAllForUser(user, query);
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Mark all notifications as read for the authenticated user' })
  @ApiOkResponse({ type: MarkAllNotificationsReadResponseDto })
  markAllAsRead(@CurrentUser() user: AuthUser, @Body() dto: MarkNotificationsReadDto) {
    return this.notificationsService.markAllAsRead(user, dto);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark a single notification as read' })
  @ApiParam({ name: 'id', type: String })
  @ApiOkResponse({ type: MarkNotificationReadResponseDto })
  markAsRead(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.notificationsService.markAsRead(user, id);
  }
}
