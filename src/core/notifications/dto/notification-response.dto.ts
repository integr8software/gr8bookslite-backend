import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MembershipRole, NotificationAudienceScope, NotificationCategory } from '#gr8neo/prisma/core';

export class NotificationItemResponseDto {
  @ApiProperty({ example: '101' })
  id!: string;

  @ApiProperty({ example: '55' })
  notificationId!: string;

  @ApiProperty({ enum: NotificationCategory, example: NotificationCategory.ANNOUNCEMENT })
  category!: NotificationCategory;

  @ApiProperty({ example: 'ALL' })
  targetSystem!: string;

  @ApiProperty({ example: 'ANNOUNCEMENT_PUBLISHED' })
  type!: string;

  @ApiProperty({ example: 'System Maintenance Notice' })
  title!: string;

  @ApiProperty({ example: 'Scheduled maintenance tonight at 11:00 PM.' })
  body!: string;

  @ApiProperty({ example: '/workspace/dashboard' })
  href!: string;

  @ApiProperty({ example: 'Just now' })
  time!: string;

  @ApiProperty({ example: false })
  isRead!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  readAt!: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  companyId!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  branchUnitId!: number | null;

  @ApiProperty({ enum: NotificationAudienceScope, example: NotificationAudienceScope.DIRECT_USERS })
  audienceScope!: NotificationAudienceScope;

  @ApiPropertyOptional({ enum: MembershipRole, nullable: true })
  targetMembershipRole!: MembershipRole | null;

  @ApiPropertyOptional({ type: Object, nullable: true })
  metadata!: Record<string, unknown> | null;

  @ApiProperty({ example: '2026-11-07T04:00:00.000Z' })
  createdAt!: string;
}

export class NotificationsListResponseDto {
  @ApiProperty({ type: [NotificationItemResponseDto] })
  notifications!: NotificationItemResponseDto[];

  @ApiProperty({ example: 3 })
  unreadCount!: number;

  @ApiProperty({ example: 12 })
  total!: number;

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 30 })
  limit!: number;
}

export class MarkNotificationReadResponseDto {
  @ApiProperty({ example: '101' })
  id!: string;

  @ApiProperty({ example: '55' })
  notificationId!: string;

  @ApiProperty({ example: true })
  isRead!: boolean;

  @ApiProperty({ example: '2026-11-07T04:05:00.000Z' })
  readAt!: string;
}

export class MarkAllNotificationsReadResponseDto {
  @ApiProperty({ example: 4 })
  updatedCount!: number;

  @ApiProperty({ example: '2026-11-07T04:05:00.000Z' })
  readAt!: string;
}
