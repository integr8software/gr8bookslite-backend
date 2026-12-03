import { AnnouncementCompanyScope, AnnouncementRecipientScope, AnnouncementStatus, MembershipRole, MembershipStatus, SystemRole } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { buildVisibleAnnouncementWhere } from './announcement-visibility.util';

describe('buildVisibleAnnouncementWhere', () => {
  const now = new Date('2026-11-26T00:00:00Z');
  const user = (overrides: Partial<AuthUser> = {}) =>
    ({
      id: 1,
      companyId: 7,
      systemRole: SystemRole.STANDARD,
      membershipRole: MembershipRole.USER,
      membershipStatus: MembershipStatus.ACTIVE,
      ...overrides,
    }) as AuthUser;

  const base = (companyId: number) => ({
    status: AnnouncementStatus.PUBLISHED,
    publishAt: { lte: now },
    expiresAt: { gt: now },
    OR: [{ companyScope: AnnouncementCompanyScope.ALL }, { companies: { some: { companyId } } }],
  });

  it.each([
    ['SUPER_ADMIN', { systemRole: SystemRole.SUPER_ADMIN }],
    ['no company', { companyId: null }],
    ['INVITED', { membershipStatus: MembershipStatus.INVITED }],
    ['SUSPENDED', { membershipStatus: MembershipStatus.SUSPENDED }],
    ['null membership', { membershipStatus: null }],
  ])('returns null for %s', (_label, overrides) => {
    expect(buildVisibleAnnouncementWhere(user(overrides as Partial<AuthUser>), now)).toBeNull();
  });

  it('limits an ACTIVE USER to ALL_ACCOUNTS announcements', () => {
    expect(buildVisibleAnnouncementWhere(user(), now)).toEqual({ ...base(7), recipientScope: AnnouncementRecipientScope.ALL_ACCOUNTS });
  });

  it('applies no recipientScope filter for an ADMIN', () => {
    expect(buildVisibleAnnouncementWhere(user({ membershipRole: MembershipRole.ADMIN }), now)).toEqual(base(7));
  });

  it('scopes to the active company', () => {
    expect(buildVisibleAnnouncementWhere(user({ companyId: 8 }), now)).toEqual({
      ...base(8),
      recipientScope: AnnouncementRecipientScope.ALL_ACCOUNTS,
    });
  });
});
