import { Prisma } from '#gr8neo/prisma/core';
import type { MasterAnnouncementResponseDto } from '../dto/master-announcement-response.dto';
import { deriveAnnouncementState } from '../utils/announcement-state.util';

export const masterAnnouncementInclude = Prisma.validator<Prisma.AnnouncementInclude>()({
  companies: { select: { companyId: true }, orderBy: [{ companyId: 'asc' }] },
});

export type MasterAnnouncementRecord = Prisma.AnnouncementGetPayload<{ include: typeof masterAnnouncementInclude }>;

export function mapMasterAnnouncement(a: MasterAnnouncementRecord, now: Date): MasterAnnouncementResponseDto {
  return {
    id: a.id,
    title: a.title,
    body: a.body,
    severity: a.severity,
    companyScope: a.companyScope,
    recipientScope: a.recipientScope,
    companyIds: a.companies.map((c) => c.companyId),
    status: a.status,
    state: deriveAnnouncementState(a, now),
    publishAt: a.publishAt,
    expiresAt: a.expiresAt,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}
