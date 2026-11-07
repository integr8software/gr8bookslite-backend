import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { MembershipStatus, NotificationAudienceScope, Prisma, UserStatus } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../common/utils/id.util';
import { CorePrismaService } from '../../prisma/core-prisma.service';
import type { GetNotificationsQueryDto } from './dto/get-notifications-query.dto';
import type { MarkNotificationsReadDto } from './dto/mark-notifications-read.dto';
import type {
  MarkAllNotificationsReadResponseDto,
  MarkNotificationReadResponseDto,
  NotificationItemResponseDto,
  NotificationsListResponseDto,
} from './dto/notification-response.dto';
import { mapNotificationRecipientToDto, mapSocketNotificationPayload, NotificationRecipientWithNotificationInclude } from './mappers/notification.mapper';
import { NotificationsGateway } from './notifications.gateway';
import { NOTIFICATION_SOCKET_EVENTS, type DispatchNotificationInput } from './types/notification.types';
import { buildCompanyAllRoom, resolveTargetSocketRooms } from './utils/notification-rooms.util';

const DefaultNotificationsPage = 1;
const DefaultNotificationsLimit = 30;

@Injectable()
export class NotificationsService {
  private get db() {
    return this.prisma.persistence;
  }

  constructor(
    private readonly prisma: CorePrismaService,
    private readonly gateway: NotificationsGateway,
  ) {}

  async findAllForUser(user: AuthUser, query: GetNotificationsQueryDto = {}): Promise<NotificationsListResponseDto> {
    const page = query.page ?? DefaultNotificationsPage;
    const limit = query.limit ?? DefaultNotificationsLimit;
    const skip = (page - 1) * limit;
    const tab = query.tab ?? 'all';
    const activeCompanyId = query.companyId ?? user.companyId ?? null;

    const companyScopeFilter: Prisma.NotificationRecipientWhereInput =
      activeCompanyId !== null
        ? {
            OR: [{ companyId: activeCompanyId }, { companyId: null }],
          }
        : {};

    const tabWhere: Prisma.NotificationRecipientWhereInput = tab === 'unread' ? { isRead: false } : tab === 'read' ? { isRead: true } : {};

    const systemFilter =
      query.system && query.system !== 'ALL'
        ? {
            notification: {
              targetSystem: { in: [query.system, 'ALL'] },
            },
          }
        : {};

    const listWhere: Prisma.NotificationRecipientWhereInput = {
      userId: user.id,
      ...companyScopeFilter,
      ...tabWhere,
      ...(systemFilter as Record<string, unknown>),
    };

    const unreadWhere: Prisma.NotificationRecipientWhereInput = {
      userId: user.id,
      ...companyScopeFilter,
      ...(systemFilter as Record<string, unknown>),
      isRead: false,
    };

    const [rows, total, unreadCount] = await Promise.all([
      this.db.notificationRecipient.findMany({
        where: listWhere,
        include: NotificationRecipientWithNotificationInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.db.notificationRecipient.count({ where: listWhere }),
      this.db.notificationRecipient.count({ where: unreadWhere }),
    ]);

    const now = new Date();
    return {
      notifications: rows.map((row) => mapNotificationRecipientToDto(row, now)),
      unreadCount,
      total,
      page,
      limit,
    };
  }

  async markAsRead(user: AuthUser, idParam: string): Promise<MarkNotificationReadResponseDto> {
    const parsedId = parsePositiveBigIntId(idParam, 'notification id');

    const recipient = await this.db.notificationRecipient.findFirst({
      where: {
        userId: user.id,
        OR: [{ id: parsedId }, { notificationId: parsedId }],
      },
    });

    if (!recipient) {
      throw new NotFoundException('Notification not found.');
    }

    const now = recipient.readAt ?? new Date();
    const updated = recipient.isRead
      ? recipient
      : await this.db.notificationRecipient.update({
          where: { id: recipient.id },
          data: {
            isRead: true,
            readAt: now,
          },
        });

    const response: MarkNotificationReadResponseDto = {
      id: updated.id.toString(),
      notificationId: updated.notificationId.toString(),
      isRead: true,
      readAt: (updated.readAt ?? now).toISOString(),
    };

    this.gateway.emitToUser(user.id, NOTIFICATION_SOCKET_EVENTS.NOTIFICATION_READ, response);

    return response;
  }

  async markAllAsRead(user: AuthUser, dto: MarkNotificationsReadDto = {}): Promise<MarkAllNotificationsReadResponseDto> {
    const activeCompanyId = dto.companyId ?? user.companyId ?? null;
    const now = new Date();

    const where: Prisma.NotificationRecipientWhereInput = {
      userId: user.id,
      isRead: false,
      ...(activeCompanyId !== null
        ? {
            OR: [{ companyId: activeCompanyId }, { companyId: null }],
          }
        : {}),
    };

    const result = await this.db.notificationRecipient.updateMany({
      where,
      data: {
        isRead: true,
        readAt: now,
      },
    });

    const response: MarkAllNotificationsReadResponseDto = {
      updatedCount: result.count,
      readAt: now.toISOString(),
    };

    this.gateway.emitToUser(user.id, NOTIFICATION_SOCKET_EVENTS.NOTIFICATION_READ_ALL, {
      ...response,
      companyId: activeCompanyId,
    });

    return response;
  }

  /**
   * Unified dispatcher supporting:
   * 1. DIRECT_USERS (e.g. Approval workflow notifications to specific userIds)
   * 2. EVERYONE (Super Admin announcement to all active users)
   * 3. SPECIFIC_COMPANIES_ALL (Super Admin announcement to all members of selected companies)
   * 4. SPECIFIC_COMPANIES_ROLE (Super Admin announcement to ADMIN-only or USER-only in selected companies)
   */
  async dispatch(input: DispatchNotificationInput): Promise<{
    notificationId: string;
    recipientCount: number;
    deduplicated: boolean;
  }> {
    const audienceScope = input.audienceScope ?? NotificationAudienceScope.DIRECT_USERS;
    const title = input.title.trim();
    const body = input.body.trim();
    const href = input.href.trim() || '/';
    const type = input.type.trim() || 'GENERAL';
    const idempotencyKey = input.idempotencyKey?.trim() || null;

    if (!title || !body) {
      throw new BadRequestException('Notification title and body are required.');
    }

    if (idempotencyKey) {
      const existing = await this.db.notification.findUnique({
        where: { idempotencyKey },
        select: {
          id: true,
          _count: { select: { recipients: true } },
        },
      });

      if (existing) {
        return {
          notificationId: existing.id.toString(),
          recipientCount: existing._count.recipients,
          deduplicated: true,
        };
      }
    }

    const resolvedTargets = await this.resolveAudienceRecipients(input, audienceScope);

    const created = await this.db.$transaction(async (tx) => {
      const notification = await tx.notification.create({
        data: {
          category: input.category,
          targetSystem: (input.targetSystem as unknown as import('#gr8neo/prisma/core').NotificationSystem) ?? 'ALL',
          type,
          title,
          body,
          href,
          companyId: input.companyId ?? null,
          branchUnitId: input.branchUnitId ?? null,
          actorUserId: input.actorUserId ?? null,
          audienceScope,
          targetMembershipRole: audienceScope === NotificationAudienceScope.SPECIFIC_COMPANIES_ROLE ? (input.targetMembershipRole ?? null) : null,
          idempotencyKey,
          metadata: input.metadata ?? Prisma.DbNull,
          ...(resolvedTargets.targetCompanyIds.length > 0
            ? {
                companyTargets: {
                  createMany: {
                    data: resolvedTargets.targetCompanyIds.map((companyId) => ({ companyId })),
                    skipDuplicates: true,
                  },
                },
              }
            : {}),
        },
      });

      if (resolvedTargets.recipients.length > 0) {
        await tx.notificationRecipient.createMany({
          data: resolvedTargets.recipients.map((recipient) => ({
            notificationId: notification.id,
            userId: recipient.userId,
            companyId: recipient.companyId,
          })),
          skipDuplicates: true,
        });
      }

      return notification;
    });

    const socketPayload: NotificationItemResponseDto = mapSocketNotificationPayload({
      notification: created,
      companyId: input.companyId ?? null,
    });

    const rooms = resolveTargetSocketRooms({
      audienceScope,
      companyId: input.companyId ?? null,
      recipientUserIds: resolvedTargets.recipients.map((r) => r.userId),
      targetCompanyIds: resolvedTargets.targetCompanyIds,
      targetMembershipRole: input.targetMembershipRole ?? null,
    });

    this.gateway.emitToRooms(rooms, NOTIFICATION_SOCKET_EVENTS.NOTIFICATION_NEW, socketPayload);

    return {
      notificationId: created.id.toString(),
      recipientCount: resolvedTargets.recipients.length,
      deduplicated: false,
    };
  }

  emitCompanyApprovalUpdated(companyId: number, payload: Record<string, unknown>): void {
    if (!Number.isInteger(companyId) || companyId <= 0) {
      return;
    }

    this.gateway.emitToRooms([buildCompanyAllRoom(companyId)], NOTIFICATION_SOCKET_EVENTS.APPROVAL_UPDATED, {
      companyId,
      ...payload,
    });
  }

  private async resolveAudienceRecipients(
    input: DispatchNotificationInput,
    audienceScope: NotificationAudienceScope,
  ): Promise<{
    recipients: Array<{ userId: number; companyId: number | null }>;
    targetCompanyIds: number[];
  }> {
    switch (audienceScope) {
      case NotificationAudienceScope.EVERYONE: {
        const users = await this.db.user.findMany({
          where: { status: UserStatus.ACTIVE },
          select: { id: true },
        });

        return {
          recipients: users.map((u) => ({ userId: u.id, companyId: null })),
          targetCompanyIds: [],
        };
      }

      case NotificationAudienceScope.SPECIFIC_COMPANIES_ALL: {
        const targetCompanyIds = normalizePositiveIds(input.targetCompanyIds);
        if (targetCompanyIds.length === 0) {
          return { recipients: [], targetCompanyIds: [] };
        }

        const memberships = await this.db.membership.findMany({
          where: {
            companyId: { in: targetCompanyIds },
            status: MembershipStatus.ACTIVE,
            user: { status: UserStatus.ACTIVE },
          },
          select: {
            userId: true,
            companyId: true,
          },
        });

        return {
          recipients: deduplicateRecipientsByUser(
            memberships.map((m) => ({
              userId: m.userId,
              companyId: targetCompanyIds.length === 1 ? m.companyId : null,
            })),
          ),
          targetCompanyIds,
        };
      }

      case NotificationAudienceScope.SPECIFIC_COMPANIES_ROLE: {
        const targetCompanyIds = normalizePositiveIds(input.targetCompanyIds);
        if (targetCompanyIds.length === 0 || !input.targetMembershipRole) {
          return { recipients: [], targetCompanyIds };
        }

        const memberships = await this.db.membership.findMany({
          where: {
            companyId: { in: targetCompanyIds },
            role: input.targetMembershipRole,
            status: MembershipStatus.ACTIVE,
            user: { status: UserStatus.ACTIVE },
          },
          select: {
            userId: true,
            companyId: true,
          },
        });

        return {
          recipients: deduplicateRecipientsByUser(
            memberships.map((m) => ({
              userId: m.userId,
              companyId: targetCompanyIds.length === 1 ? m.companyId : null,
            })),
          ),
          targetCompanyIds,
        };
      }

      case NotificationAudienceScope.DIRECT_USERS:
      default: {
        const userIds = normalizePositiveIds(input.recipientUserIds);
        const companyId = input.companyId ?? null;
        return {
          recipients: userIds.map((userId) => ({ userId, companyId })),
          targetCompanyIds: companyId ? [companyId] : [],
        };
      }
    }
  }
}

function normalizePositiveIds(ids: readonly number[] | undefined): number[] {
  if (!ids?.length) return [];
  return [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
}

function deduplicateRecipientsByUser(rows: ReadonlyArray<{ userId: number; companyId: number | null }>): Array<{ userId: number; companyId: number | null }> {
  const byUser = new Map<number, { userId: number; companyId: number | null }>();
  for (const row of rows) {
    if (!byUser.has(row.userId)) {
      byUser.set(row.userId, row);
    }
  }
  return [...byUser.values()];
}
