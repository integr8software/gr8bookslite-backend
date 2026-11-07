import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { AppRole } from '../../../common/enums/app-role.enum';
import { RolesGuard } from '../../../common/guards/roles.guard';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { AnnouncementQueryDto } from './dto/announcement-query.dto';
import { AnnouncementItemResponseDto, AnnouncementsListResponseDto, AnnouncementStatsResponseDto } from './dto/announcement-response.dto';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';
import { UpdateAnnouncementDto } from './dto/update-announcement.dto';
import { MasterAnnouncementsService } from './master-announcements.service';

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
  @ApiOperation({ summary: 'List platform announcements with stats' })
  @ApiOkResponse({ type: AnnouncementsListResponseDto })
  list(@Query() query: AnnouncementQueryDto) {
    return this.masterAnnouncementsService.list(query);
  }

  @Get('stats')
  @ApiOperation({ summary: 'Get summary stats of announcements' })
  @ApiOkResponse({ type: AnnouncementStatsResponseDto })
  getStats() {
    return this.masterAnnouncementsService.getStats();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single announcement by ID' })
  @ApiOkResponse({ type: AnnouncementItemResponseDto })
  getById(@Param('id', ParseIntPipe) id: number) {
    return this.masterAnnouncementsService.getById(id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new announcement' })
  @ApiCreatedResponse({ type: AnnouncementItemResponseDto })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateAnnouncementDto) {
    return this.masterAnnouncementsService.create(dto, user.id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update an existing announcement' })
  @ApiOkResponse({ type: AnnouncementItemResponseDto })
  update(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Body() dto: UpdateAnnouncementDto) {
    return this.masterAnnouncementsService.update(id, dto, user.id);
  }

  @Post(':id/publish')
  @ApiOperation({ summary: 'Publish an announcement immediately and dispatch notifications' })
  @ApiOkResponse({ type: AnnouncementItemResponseDto })
  publish(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.masterAnnouncementsService.publish(id, user.id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete an announcement' })
  @ApiOkResponse({ description: 'Announcement deleted.' })
  delete(@Param('id', ParseIntPipe) id: number) {
    return this.masterAnnouncementsService.delete(id);
  }
}
