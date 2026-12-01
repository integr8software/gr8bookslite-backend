import { AnnouncementCompanyScope, AnnouncementStatus } from '#gr8neo/prisma/core';
import { buildAnnouncementStateWhere, deriveAnnouncementState, getAnnouncementRooms } from './announcement-state.util';

describe('announcement-state.util', () => {
  const now = new Date('2026-11-26T10:00:00Z');
  const past = new Date('2026-11-25T10:00:00Z');
  const future = new Date('2026-11-27T10:00:00Z');

  describe('deriveAnnouncementState', () => {
    it.each([
      ['DRAFT', { status: AnnouncementStatus.DRAFT, publishAt: null, expiresAt: future }],
      ['ARCHIVED', { status: AnnouncementStatus.ARCHIVED, publishAt: past, expiresAt: future }],
      ['SCHEDULED', { status: AnnouncementStatus.PUBLISHED, publishAt: future, expiresAt: new Date('2026-11-28T10:00:00Z') }],
      ['LIVE', { status: AnnouncementStatus.PUBLISHED, publishAt: past, expiresAt: future }],
      ['LIVE', { status: AnnouncementStatus.PUBLISHED, publishAt: now, expiresAt: future }],
      ['EXPIRED', { status: AnnouncementStatus.PUBLISHED, publishAt: past, expiresAt: past }],
      ['EXPIRED', { status: AnnouncementStatus.PUBLISHED, publishAt: past, expiresAt: now }],
    ])('derives %s', (expected, announcement) => {
      expect(deriveAnnouncementState(announcement, now)).toBe(expected);
    });
  });

  describe('buildAnnouncementStateWhere', () => {
    it('matches live rows by status and dates', () => {
      expect(buildAnnouncementStateWhere('LIVE', now)).toEqual({
        status: AnnouncementStatus.PUBLISHED,
        publishAt: { lte: now },
        expiresAt: { gt: now },
      });
    });

    it('matches scheduled and expired rows by status and dates', () => {
      expect(buildAnnouncementStateWhere('SCHEDULED', now)).toEqual({
        status: AnnouncementStatus.PUBLISHED,
        publishAt: { gt: now },
        expiresAt: { gt: now },
      });
      expect(buildAnnouncementStateWhere('EXPIRED', now)).toEqual({ status: AnnouncementStatus.PUBLISHED, expiresAt: { lte: now } });
    });

    it('matches draft and archived rows by status only', () => {
      expect(buildAnnouncementStateWhere('DRAFT', now)).toEqual({ status: AnnouncementStatus.DRAFT });
      expect(buildAnnouncementStateWhere('ARCHIVED', now)).toEqual({ status: AnnouncementStatus.ARCHIVED });
    });
  });

  describe('getAnnouncementRooms', () => {
    it('targets the platform room for ALL', () => {
      expect(getAnnouncementRooms({ companyScope: AnnouncementCompanyScope.ALL, companyIds: [] })).toEqual(['platform']);
    });

    it('targets each company room for SELECTED', () => {
      expect(getAnnouncementRooms({ companyScope: AnnouncementCompanyScope.SELECTED, companyIds: [1, 2] })).toEqual(['company:1', 'company:2']);
    });
  });
});
