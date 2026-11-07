import { Injectable, NotFoundException } from '@nestjs/common';
import { MembershipRole, NotificationAudienceScope, NotificationCategory } from '#gr8neo/prisma/core';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import type { NotificationSystem } from '../../notifications/types/notification.types';
import type { AnnouncementQueryDto } from './dto/announcement-query.dto';
import type { AnnouncementItemResponseDto, AnnouncementsListResponseDto, AnnouncementStatsResponseDto } from './dto/announcement-response.dto';
import type { CreateAnnouncementDto } from './dto/create-announcement.dto';
import type { UpdateAnnouncementDto } from './dto/update-announcement.dto';

interface RawAnnouncementRow {
  id: number;
  title: string;
  summary: string | null;
  content: string;
  category: string;
  targetSystem: string;
  audienceScope: string;
  targetMembershipRole: string | null;
  status: string;
  scheduledAt: Date | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdBy?: {
    name: string;
  } | null;
  targetCompanies?: Array<{
    companyId: number;
    company: {
      id: number;
      name: string;
    };
  }>;
}

@Injectable()
export class MasterAnnouncementsService {
  constructor(
    private readonly db: CorePrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async getStats(): Promise<AnnouncementStatsResponseDto> {
    const [published, drafts, scheduled, archived] = await Promise.all([
      (this.db as any).announcement.count({ where: { status: 'PUBLISHED' } }),
      (this.db as any).announcement.count({ where: { status: 'DRAFT' } }),
      (this.db as any).announcement.count({ where: { status: 'SCHEDULED' } }),
      (this.db as any).announcement.count({ where: { status: 'ARCHIVED' } }),
    ]);

    return {
      published,
      drafts,
      scheduled,
      archived,
      total: published + drafts + scheduled + archived,
    };
  }

  async list(query: AnnouncementQueryDto): Promise<AnnouncementsListResponseDto> {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};

    if (query.status && query.status !== 'ALL') {
      where.status = query.status;
    }

    if (query.system && query.system !== 'ALL') {
      where.targetSystem = query.system;
    }

    if (query.category && query.category !== 'ALL') {
      where.category = query.category;
    }

    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { title: { contains: term, mode: 'insensitive' } },
        { summary: { contains: term, mode: 'insensitive' } },
        { content: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [rows, total, stats] = await Promise.all([
      (this.db as any).announcement.findMany({
        where,
        include: {
          createdBy: { select: { name: true } },
          targetCompanies: {
            include: { company: { select: { id: true, name: true } } },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      (this.db as any).announcement.count({ where }),
      this.getStats(),
    ]);

    return {
      items: (rows as RawAnnouncementRow[]).map(this.mapToDto),
      stats,
      total,
      page,
      limit,
    };
  }

  async getById(id: number): Promise<AnnouncementItemResponseDto> {
    const row = await (this.db as any).announcement.findUnique({
      where: { id },
      include: {
        createdBy: { select: { name: true } },
        targetCompanies: {
          include: { company: { select: { id: true, name: true } } },
        },
      },
    });

    if (!row) {
      throw new NotFoundException(`Announcement #${id} not found.`);
    }

    return this.mapToDto(row as RawAnnouncementRow);
  }

  async create(dto: CreateAnnouncementDto, actorUserId: number): Promise<AnnouncementItemResponseDto> {
    const status = dto.status ?? 'DRAFT';
    const isPublished = status === 'PUBLISHED';
    const publishedAt = isPublished ? new Date() : null;
    const scheduledAt = dto.scheduledAt ? new Date(dto.scheduledAt) : null;

    const created = await (this.db as any).announcement.create({
      data: {
        title: dto.title.trim(),
        summary: dto.summary?.trim() || null,
        content: dto.content.trim(),
        category: dto.category ?? 'GENERAL',
        targetSystem: dto.targetSystem ?? 'ALL',
        audienceScope: dto.audienceScope ?? 'EVERYONE',
        targetMembershipRole: dto.targetMembershipRole ?? null,
        status,
        scheduledAt,
        publishedAt,
        createdById: actorUserId,
        ...(dto.targetCompanyIds && dto.targetCompanyIds.length > 0
          ? {
              targetCompanies: {
                createMany: {
                  data: dto.targetCompanyIds.map((companyId) => ({ companyId })),
                  skipDuplicates: true,
                },
              },
            }
          : {}),
      },
      include: {
        createdBy: { select: { name: true } },
        targetCompanies: {
          include: { company: { select: { id: true, name: true } } },
        },
      },
    });

    if (isPublished) {
      await this.dispatchNotificationForAnnouncement(created as RawAnnouncementRow, actorUserId);
    }

    return this.mapToDto(created as RawAnnouncementRow);
  }

  async update(id: number, dto: UpdateAnnouncementDto, actorUserId: number): Promise<AnnouncementItemResponseDto> {
    const existing = await (this.db as any).announcement.findUnique({
      where: { id },
      include: { targetCompanies: true },
    });

    if (!existing) {
      throw new NotFoundException(`Announcement #${id} not found.`);
    }

    const wasPublished = existing.status === 'PUBLISHED';
    const willBePublished = dto.status === 'PUBLISHED';
    const publishedAt = willBePublished && !wasPublished ? new Date() : existing.publishedAt;
    const scheduledAt = dto.scheduledAt !== undefined ? (dto.scheduledAt ? new Date(dto.scheduledAt) : null) : existing.scheduledAt;

    const updated = await (this.db as any).$transaction(async (tx: any) => {
      if (dto.targetCompanyIds !== undefined) {
        await tx.announcementCompanyTarget.deleteMany({
          where: { announcementId: id },
        });

        if (dto.targetCompanyIds.length > 0) {
          await tx.announcementCompanyTarget.createMany({
            data: dto.targetCompanyIds.map((companyId) => ({
              announcementId: id,
              companyId,
            })),
            skipDuplicates: true,
          });
        }
      }

      return tx.announcement.update({
        where: { id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.summary !== undefined ? { summary: dto.summary?.trim() || null } : {}),
          ...(dto.content !== undefined ? { content: dto.content.trim() } : {}),
          ...(dto.category !== undefined ? { category: dto.category } : {}),
          ...(dto.targetSystem !== undefined ? { targetSystem: dto.targetSystem } : {}),
          ...(dto.audienceScope !== undefined ? { audienceScope: dto.audienceScope } : {}),
          ...(dto.targetMembershipRole !== undefined ? { targetMembershipRole: dto.targetMembershipRole ?? null } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          publishedAt,
          scheduledAt,
        },
        include: {
          createdBy: { select: { name: true } },
          targetCompanies: {
            include: { company: { select: { id: true, name: true } } },
          },
        },
      });
    });

    if (!wasPublished && willBePublished) {
      await this.dispatchNotificationForAnnouncement(updated as RawAnnouncementRow, actorUserId);
    }

    return this.mapToDto(updated as RawAnnouncementRow);
  }

  async publish(id: number, actorUserId: number): Promise<AnnouncementItemResponseDto> {
    const existing = await (this.db as any).announcement.findUnique({
      where: { id },
      include: {
        createdBy: { select: { name: true } },
        targetCompanies: {
          include: { company: { select: { id: true, name: true } } },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException(`Announcement #${id} not found.`);
    }

    if (existing.status === 'PUBLISHED') {
      return this.mapToDto(existing as RawAnnouncementRow);
    }

    const updated = await (this.db as any).announcement.update({
      where: { id },
      data: {
        status: 'PUBLISHED',
        publishedAt: new Date(),
      },
      include: {
        createdBy: { select: { name: true } },
        targetCompanies: {
          include: { company: { select: { id: true, name: true } } },
        },
      },
    });

    await this.dispatchNotificationForAnnouncement(updated as RawAnnouncementRow, actorUserId);

    return this.mapToDto(updated as RawAnnouncementRow);
  }

  async delete(id: number): Promise<{ success: boolean }> {
    const existing = await (this.db as any).announcement.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException(`Announcement #${id} not found.`);
    }

    await (this.db as any).announcement.delete({ where: { id } });
    return { success: true };
  }

  private async dispatchNotificationForAnnouncement(announcement: RawAnnouncementRow, actorUserId: number) {
    const companyIds = (announcement.targetCompanies ?? []).map((t) => t.companyId);

    const audienceScope =
      announcement.audienceScope === 'SPECIFIC_COMPANIES_ALL'
        ? NotificationAudienceScope.SPECIFIC_COMPANIES_ALL
        : announcement.audienceScope === 'SPECIFIC_COMPANIES_ROLE'
          ? NotificationAudienceScope.SPECIFIC_COMPANIES_ROLE
          : NotificationAudienceScope.EVERYONE;

    const targetRole =
      announcement.targetMembershipRole === 'ADMIN' ? MembershipRole.ADMIN : announcement.targetMembershipRole === 'USER' ? MembershipRole.USER : null;

    await this.notificationsService.dispatch({
      category: NotificationCategory.ANNOUNCEMENT,
      targetSystem: announcement.targetSystem as NotificationSystem,
      type: `ANNOUNCEMENT_${announcement.category}`,
      title: announcement.title,
      body: announcement.summary || (announcement.content.length > 180 ? `${announcement.content.slice(0, 180)}...` : announcement.content),
      href: '/master/announcements',
      actorUserId,
      audienceScope,
      targetMembershipRole: targetRole,
      targetCompanyIds: companyIds,
      idempotencyKey: `announcement-broadcast-${announcement.id}`,
    });
  }

  private mapToDto(row: RawAnnouncementRow): AnnouncementItemResponseDto {
    return {
      id: row.id,
      title: row.title,
      summary: row.summary,
      content: row.content,
      category: row.category,
      targetSystem: row.targetSystem,
      audienceScope: row.audienceScope,
      targetMembershipRole: row.targetMembershipRole,
      status: row.status,
      scheduledAt: row.scheduledAt ? row.scheduledAt.toISOString() : null,
      publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
      createdByUserName: row.createdBy?.name ?? null,
      targetCompanies: (row.targetCompanies ?? []).map((t) => ({
        companyId: t.companyId,
        companyName: t.company?.name ?? `Company #${t.companyId}`,
      })),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
