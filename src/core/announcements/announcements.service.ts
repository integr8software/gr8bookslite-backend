import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AnnouncementSeverity } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { CorePrismaService } from '../../prisma/core-prisma.service';
import { RealtimeRooms } from '../realtime/realtime.constants';
import { RealtimeService } from '../realtime/realtime.service';
import type { ActiveAnnouncementsResponseDto } from './dto/active-announcement-response.dto';
import { buildVisibleAnnouncementWhere } from './utils/announcement-visibility.util';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class AnnouncementsService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: CorePrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async findActive(user: AuthUser): Promise<ActiveAnnouncementsResponseDto> {
    const where = buildVisibleAnnouncementWhere(user, new Date());
    if (!where) return { announcements: [] };
    const rows = await this.prisma.announcement.findMany({
      where,
      include: { receipts: { where: { userId: user.id } } },
      orderBy: { publishAt: 'desc' },
    });
    return {
      announcements: rows.map((row) => ({
        id: row.id,
        title: row.title,
        body: row.body,
        severity: row.severity,
        publishAt: row.publishAt as Date,
        expiresAt: row.expiresAt,
        isRead: !!row.receipts[0]?.readAt,
        isAcknowledged: !!row.receipts[0]?.acknowledgedAt,
      })),
    };
  }

  async read(user: AuthUser, id: string) {
    await this.findVisible(user, id);
    const readAt = new Date();
    await this.saveReceipt(user, id, { readAt });
    return { message: 'Announcement marked as read.' };
  }

  async acknowledge(user: AuthUser, id: string) {
    const announcement = await this.findVisible(user, id);
    if (announcement.severity !== AnnouncementSeverity.CRITICAL) {
      throw new BadRequestException('Only critical announcements can be acknowledged.');
    }
    const now = new Date();
    await this.saveReceipt(user, id, { readAt: now, acknowledgedAt: now });
    return { message: 'Announcement acknowledged.' };
  }

  private async findVisible(user: AuthUser, id: string) {
    if (!UUID_PATTERN.test(id)) throw new BadRequestException('Announcement ID is invalid.');
    const visible = buildVisibleAnnouncementWhere(user, new Date());
    const announcement = visible ? await this.prisma.announcement.findFirst({ where: { ...visible, id } }) : null;
    if (!announcement) throw new NotFoundException('Announcement not found.');
    return announcement;
  }

  private async saveReceipt(user: AuthUser, announcementId: string, data: { readAt: Date; acknowledgedAt?: Date }) {
    await this.prisma.announcementReceipt.upsert({
      where: { announcementId_userId: { announcementId, userId: user.id } },
      create: { announcementId, userId: user.id, ...data },
      update: data,
    });
    this.realtime.emit(RealtimeRooms.user(user.id), 'announcements.changed');
  }
}
