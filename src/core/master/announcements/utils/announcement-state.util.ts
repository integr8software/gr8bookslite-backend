import { AnnouncementCompanyScope, AnnouncementStatus, Prisma } from '#gr8neo/prisma/core';
import { RealtimeRooms } from '../../../realtime/realtime.constants';

export const AnnouncementDerivedState = {
  DRAFT: 'DRAFT',
  SCHEDULED: 'SCHEDULED',
  LIVE: 'LIVE',
  EXPIRED: 'EXPIRED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type AnnouncementDerivedState = (typeof AnnouncementDerivedState)[keyof typeof AnnouncementDerivedState];

export function deriveAnnouncementState(a: { status: AnnouncementStatus; publishAt: Date | null; expiresAt: Date }, now: Date): AnnouncementDerivedState {
  if (a.status === AnnouncementStatus.DRAFT) return 'DRAFT';
  if (a.status === AnnouncementStatus.ARCHIVED) return 'ARCHIVED';
  if (a.expiresAt <= now) return 'EXPIRED';
  return a.publishAt && a.publishAt > now ? 'SCHEDULED' : 'LIVE';
}

/** Database-side twin of deriveAnnouncementState, used by the list filter. */
export function buildAnnouncementStateWhere(state: AnnouncementDerivedState, now: Date): Prisma.AnnouncementWhereInput {
  const published = AnnouncementStatus.PUBLISHED;
  switch (state) {
    case 'DRAFT':
      return { status: AnnouncementStatus.DRAFT };
    case 'ARCHIVED':
      return { status: AnnouncementStatus.ARCHIVED };
    case 'EXPIRED':
      return { status: published, expiresAt: { lte: now } };
    case 'SCHEDULED':
      return { status: published, publishAt: { gt: now }, expiresAt: { gt: now } };
    case 'LIVE':
      return { status: published, publishAt: { lte: now }, expiresAt: { gt: now } };
  }
}

export function getAnnouncementRooms(a: { companyScope: AnnouncementCompanyScope; companyIds: number[] }): string[] {
  return a.companyScope === AnnouncementCompanyScope.ALL ? [RealtimeRooms.platform] : a.companyIds.map((id) => RealtimeRooms.company(id));
}
