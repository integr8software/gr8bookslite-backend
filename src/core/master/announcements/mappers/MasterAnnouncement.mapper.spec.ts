import { AnnouncementCompanyScope, AnnouncementRecipientScope, AnnouncementSeverity, AnnouncementStatus } from '#gr8neo/prisma/core';
import { mapMasterAnnouncement, type MasterAnnouncementRecord } from './MasterAnnouncement.mapper';

const now = new Date('2026-06-01T00:00:00Z');

function record(overrides: Partial<MasterAnnouncementRecord> = {}): MasterAnnouncementRecord {
  return {
    id: 'a-1',
    title: 'Maintenance',
    body: 'Downtime tonight',
    severity: AnnouncementSeverity.CRITICAL,
    companyScope: AnnouncementCompanyScope.SELECTED,
    recipientScope: AnnouncementRecipientScope.ALL_ACCOUNTS,
    status: AnnouncementStatus.PUBLISHED,
    publishAt: new Date('2026-07-01T00:00:00Z'),
    expiresAt: new Date('2026-08-01T00:00:00Z'),
    createdAt: now,
    updatedAt: now,
    companies: [{ companyId: 'c-1' }, { companyId: 'c-2' }],
    ...overrides,
  } as MasterAnnouncementRecord;
}

describe('mapMasterAnnouncement', () => {
  it('flattens targeted companies to ids and derives state from the clock', () => {
    const dto = mapMasterAnnouncement(record(), now);
    expect(dto.companyIds).toEqual(['c-1', 'c-2']);
    expect(dto.state).toBe('SCHEDULED');
    expect(dto).not.toHaveProperty('companies');
  });

  it('reports an expired published announcement as EXPIRED', () => {
    expect(mapMasterAnnouncement(record({ expiresAt: now }), now).state).toBe('EXPIRED');
  });
});
