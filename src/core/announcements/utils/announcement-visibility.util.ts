import {
  AnnouncementCompanyScope,
  AnnouncementRecipientScope,
  AnnouncementStatus,
  MembershipRole,
  MembershipStatus,
  Prisma,
  SystemRole,
} from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';

/** Null means the user can see no announcements (super admin, no company, or not an ACTIVE member). */
export function buildVisibleAnnouncementWhere(user: AuthUser, now: Date): Prisma.AnnouncementWhereInput | null {
  if (user.systemRole === SystemRole.SUPER_ADMIN || user.companyId === null || user.membershipStatus !== MembershipStatus.ACTIVE) return null;
  return {
    status: AnnouncementStatus.PUBLISHED,
    publishAt: { lte: now },
    expiresAt: { gt: now },
    OR: [{ companyScope: AnnouncementCompanyScope.ALL }, { companies: { some: { companyId: user.companyId } } }],
    ...(user.membershipRole === MembershipRole.ADMIN ? {} : { recipientScope: AnnouncementRecipientScope.ALL_ACCOUNTS }),
  };
}
