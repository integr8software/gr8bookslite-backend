import { MembershipRole, NotificationAudienceScope } from '#gr8neo/prisma/core';
import type { AuthenticatedSocketMembership } from '../types/notification.types';

export function buildGlobalAllRoom(): string {
  return 'global:all';
}

export function buildUserRoom(userId: number): string {
  return `user:${userId}`;
}

export function buildCompanyUserRoom(companyId: number, userId: number): string {
  return `company:${companyId}:user:${userId}`;
}

export function buildCompanyAllRoom(companyId: number): string {
  return `company:${companyId}:all`;
}

export function buildCompanyRoleRoom(companyId: number, role: MembershipRole): string {
  return `company:${companyId}:role:${role}`;
}

export function resolveUserSocketRooms(userId: number, memberships: readonly AuthenticatedSocketMembership[]): string[] {
  const rooms = new Set<string>([buildUserRoom(userId), buildGlobalAllRoom()]);

  for (const membership of memberships) {
    rooms.add(buildCompanyAllRoom(membership.companyId));
    rooms.add(buildCompanyRoleRoom(membership.companyId, membership.role));
    rooms.add(buildCompanyUserRoom(membership.companyId, userId));
  }

  return [...rooms];
}

export function resolveTargetSocketRooms(input: {
  audienceScope: NotificationAudienceScope;
  companyId?: number | null;
  recipientUserIds?: readonly number[];
  targetCompanyIds?: readonly number[];
  targetMembershipRole?: MembershipRole | null;
}): string[] {
  const rooms = new Set<string>();

  switch (input.audienceScope) {
    case NotificationAudienceScope.EVERYONE: {
      rooms.add(buildGlobalAllRoom());
      break;
    }
    case NotificationAudienceScope.SPECIFIC_COMPANIES_ALL: {
      for (const companyId of input.targetCompanyIds ?? []) {
        if (Number.isInteger(companyId) && companyId > 0) {
          rooms.add(buildCompanyAllRoom(companyId));
        }
      }
      break;
    }
    case NotificationAudienceScope.SPECIFIC_COMPANIES_ROLE: {
      if (input.targetMembershipRole) {
        for (const companyId of input.targetCompanyIds ?? []) {
          if (Number.isInteger(companyId) && companyId > 0) {
            rooms.add(buildCompanyRoleRoom(companyId, input.targetMembershipRole));
          }
        }
      }
      break;
    }
    case NotificationAudienceScope.DIRECT_USERS:
    default: {
      for (const userId of input.recipientUserIds ?? []) {
        if (!Number.isInteger(userId) || userId <= 0) continue;
        if (input.companyId && Number.isInteger(input.companyId) && input.companyId > 0) {
          rooms.add(buildCompanyUserRoom(input.companyId, userId));
        } else {
          rooms.add(buildUserRoom(userId));
        }
      }
      break;
    }
  }

  return [...rooms];
}

export function extractHandshakeToken(handshake: { auth?: Record<string, unknown>; headers?: Record<string, string | string[] | undefined> }): string | null {
  const authToken = handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return stripBearerPrefix(authToken.trim());
  }

  const authorizationHeader = handshake.headers?.authorization;
  const rawAuthHeader = Array.isArray(authorizationHeader) ? authorizationHeader[0] : authorizationHeader;
  if (typeof rawAuthHeader === 'string' && rawAuthHeader.trim()) {
    return stripBearerPrefix(rawAuthHeader.trim());
  }

  const cookieHeader = handshake.headers?.cookie;
  const rawCookieHeader = Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader;
  if (typeof rawCookieHeader === 'string' && rawCookieHeader.trim()) {
    const tokenFromCookie = extractCookieValue(rawCookieHeader, 'gr8booksneo.accessToken');
    if (tokenFromCookie) {
      return tokenFromCookie;
    }
  }

  return null;
}

function stripBearerPrefix(value: string): string {
  return value.replace(/^Bearer\s+/i, '').trim();
}

function extractCookieValue(cookieHeader: string, cookieName: string): string | null {
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [rawKey, ...rawValParts] = part.trim().split('=');
    if (rawKey === cookieName) {
      const rawVal = rawValParts.join('=').trim();
      if (!rawVal) return null;
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}
