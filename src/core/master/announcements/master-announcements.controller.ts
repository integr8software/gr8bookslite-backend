import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseEnumPipe, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AppRole } from '../../../common/enums/app-role.enum';
import { RolesGuard } from '../../../common/guards/roles.guard';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CreateMasterAnnouncementDto } from './dto/create-master-announcement.dto';
import { MasterAnnouncementResponseDto } from './dto/master-announcement-response.dto';
import { PublishMasterAnnouncementDto } from './dto/publish-master-announcement.dto';
import { UpdateMasterAnnouncementDto } from './dto/update-master-announcement.dto';
import { MasterAnnouncementsService } from './master-announcements.service';
import { AnnouncementDerivedState } from './utils/announcement-state.util';

@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
@ApiTags('Master Announcements')
@Roles(AppRole.SUPER_ADMIN)
@Controller({
  path: 'master/announcements',
  version: '1',
})
export class MasterAnnouncementsController {
  constructor(private readonly masterAnnouncementsService: MasterAnnouncementsService) {}

  @Get()
  @ApiOperation({ summary: 'List announcements, newest first, optionally by derived state' })
  @ApiQuery({ name: 'state', required: false, enum: AnnouncementDerivedState, enumName: 'AnnouncementDerivedState' })
  @ApiOkResponse({ description: 'Announcements retrieved.', type: [MasterAnnouncementResponseDto] })
  list(@Query('state', new ParseEnumPipe(AnnouncementDerivedState, { optional: true })) state?: AnnouncementDerivedState) {
    return this.masterAnnouncementsService.list(state);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get an announcement' })
  @ApiOkResponse({ description: 'Announcement retrieved.', type: MasterAnnouncementResponseDto })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.masterAnnouncementsService.get(id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a draft announcement' })
  @ApiCreatedResponse({ description: 'Announcement created.', type: MasterAnnouncementResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateMasterAnnouncementDto) {
    return this.masterAnnouncementsService.create(user, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a draft or published announcement' })
  @ApiOkResponse({ description: 'Announcement updated.', type: MasterAnnouncementResponseDto })
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMasterAnnouncementDto) {
    return this.masterAnnouncementsService.update(user, id, dto);
  }

  @Post(':id/publish')
  @ApiOperation({ summary: 'Publish a draft now or at publishAt' })
  @ApiCreatedResponse({ description: 'Announcement published.', type: MasterAnnouncementResponseDto })
  publish(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PublishMasterAnnouncementDto) {
    return this.masterAnnouncementsService.publish(user, id, dto);
  }

  @Post(':id/unpublish')
  @ApiOperation({ summary: 'Return a scheduled announcement to draft' })
  @ApiCreatedResponse({ description: 'Announcement unpublished.', type: MasterAnnouncementResponseDto })
  unpublish(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.masterAnnouncementsService.unpublish(user, id);
  }

  @Post(':id/archive')
  @ApiOperation({ summary: 'Archive an announcement (final)' })
  @ApiCreatedResponse({ description: 'Announcement archived.', type: MasterAnnouncementResponseDto })
  archive(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.masterAnnouncementsService.archive(user, id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Permanently delete an announcement' })
  @ApiNoContentResponse({ description: 'Announcement deleted.' })
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.masterAnnouncementsService.remove(user, id);
  }
}
