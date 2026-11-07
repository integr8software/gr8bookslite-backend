import { MembershipRole, NotificationAudienceScope, NotificationCategory, Prisma } from '#gr8neo/prisma/core';
import type { NotificationItemResponseDto } from '../dto/notification-response.dto';

export const NotificationRecipientWithNotificationInclude = {
  notification: true,
} satisfies Prisma.NotificationRecipientInclude;

export type NotificationRecipientWithNotificationPayload = Prisma.NotificationRecipientGetPayload<{
  include: typeof NotificationRecipientWithNotificationInclude;
}>;

export function formatRelativeNotificationTime(date: Date, now: Date = new Date()): string {
  const diffMs = Math.max(0, now.getTime() - date.getTime());
  const diffSeconds = Math.floor(diffMs / 1000);

  if (diffSeconds < 60) {
    return 'Just now';
  }

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return 'Yesterday';
  }
  if (diffDays < 7) {
    return `${diffDays}d ago`;
  }

  return date.toISOString().slice(0, 10);
}

export function mapNotificationRecipientToDto(row: NotificationRecipientWithNotificationPayload, now: Date = new Date()): NotificationItemResponseDto {
  const { notification } = row;
  const metadata =
    notification.metadata && typeof notification.metadata === 'object' && !Array.isArray(notification.metadata)
      ? (notification.metadata as Record<string, unknown>)
      : null;

  return {
    id: row.id.toString(),
    notificationId: notification.id.toString(),
    category: notification.category,
    targetSystem: (notification as unknown as { targetSystem?: string }).targetSystem ?? 'ALL',
    type: notification.type,
    title: notification.title,
    body: notification.body,
    href: notification.href,
    time: formatRelativeNotificationTime(notification.createdAt, now),
    isRead: row.isRead,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    companyId: row.companyId ?? notification.companyId ?? null,
    branchUnitId: notification.branchUnitId ?? null,
    audienceScope: notification.audienceScope,
    targetMembershipRole: notification.targetMembershipRole ?? null,
    metadata,
    createdAt: notification.createdAt.toISOString(),
  };
}

export function mapSocketNotificationPayload(params: {
  recipientId?: bigint | string;
  notification: {
    id: bigint;
    category: NotificationCategory;
    type: string;
    title: string;
    body: string;
    href: string;
    companyId: number | null;
    branchUnitId: number | null;
    audienceScope: NotificationAudienceScope;
    targetMembershipRole: MembershipRole | null;
    metadata: Prisma.JsonValue | null;
    createdAt: Date;
  };
  companyId?: number | null;
  now?: Date;
}): NotificationItemResponseDto {
  const { notification, now = new Date() } = params;
  const metadata =
    notification.metadata && typeof notification.metadata === 'object' && !Array.isArray(notification.metadata)
      ? (notification.metadata as Record<string, unknown>)
      : null;

  return {
    id: params.recipientId ? params.recipientId.toString() : notification.id.toString(),
    notificationId: notification.id.toString(),
    category: notification.category,
    targetSystem: (notification as unknown as { targetSystem?: string }).targetSystem ?? 'ALL',
    type: notification.type,
    title: notification.title,
    body: notification.body,
    href: notification.href,
    time: formatRelativeNotificationTime(notification.createdAt, now),
    isRead: false,
    readAt: null,
    companyId: params.companyId ?? notification.companyId ?? null,
    branchUnitId: notification.branchUnitId ?? null,
    audienceScope: notification.audienceScope,
    targetMembershipRole: notification.targetMembershipRole ?? null,
    metadata,
    createdAt: notification.createdAt.toISOString(),
  };
}
