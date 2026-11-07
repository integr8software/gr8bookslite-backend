import { MembershipRole, NotificationAudienceScope, NotificationCategory, Prisma } from '#gr8neo/prisma/core';

export const NOTIFICATION_SOCKET_NAMESPACE = '/notifications';

export const NOTIFICATION_SOCKET_EVENTS = {
  NOTIFICATION_NEW: 'notification:new',
  NOTIFICATION_READ: 'notification:read',
  NOTIFICATION_READ_ALL: 'notification:read-all',
  APPROVAL_UPDATED: 'approval:updated',
  CONTEXT_SWITCH: 'context:switch',
  CONTEXT_SWITCHED: 'context:switched',
} as const;

export type NotificationTabFilter = 'all' | 'unread' | 'read';

export type NotificationSystem = 'ALL' | 'BOOKS' | 'PAYROLL' | 'CRM';

export interface DispatchNotificationInput {
  category: NotificationCategory;
  targetSystem?: NotificationSystem;
  type: string;
  title: string;
  body: string;
  href: string;
  companyId?: number | null;
  branchUnitId?: number | null;
  actorUserId?: number | null;
  audienceScope?: NotificationAudienceScope;
  /** Used when audienceScope === DIRECT_USERS */
  recipientUserIds?: number[];
  /** Used when audienceScope === SPECIFIC_COMPANIES_ALL or SPECIFIC_COMPANIES_ROLE */
  targetCompanyIds?: number[];
  /** Used when audienceScope === SPECIFIC_COMPANIES_ROLE ('ADMIN' | 'USER') */
  targetMembershipRole?: MembershipRole | null;
  idempotencyKey?: string | null;
  metadata?: Prisma.InputJsonValue;
}

export interface AuthenticatedSocketMembership {
  companyId: number;
  role: MembershipRole;
}

export interface AuthenticatedSocketContext {
  userId: number;
  activeCompanyId: number | null;
  memberships: AuthenticatedSocketMembership[];
  rooms: string[];
}
