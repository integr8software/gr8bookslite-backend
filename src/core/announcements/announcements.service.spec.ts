import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AnnouncementSeverity, MembershipRole, MembershipStatus, SystemRole } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { AnnouncementsService } from './announcements.service';

describe('AnnouncementsService', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const user = {
    id: 5,
    companyId: 7,
    systemRole: SystemRole.STANDARD,
    membershipRole: MembershipRole.USER,
    membershipStatus: MembershipStatus.ACTIVE,
  } as AuthUser;

  let service: AnnouncementsService;
  let prisma: {
    announcement: { findMany: jest.Mock; findFirst: jest.Mock };
    announcementReceipt: { upsert: jest.Mock };
  };
  let realtime: { emit: jest.Mock };

  const row = (overrides: Record<string, unknown> = {}) => ({
    id: ID,
    title: 'T',
    body: 'B',
    severity: AnnouncementSeverity.CRITICAL,
    publishAt: new Date('2026-11-25T00:00:00Z'),
    expiresAt: new Date('2026-12-25T00:00:00Z'),
    receipts: [] as { readAt: Date | null; acknowledgedAt: Date | null }[],
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      announcement: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(row()) },
      announcementReceipt: { upsert: jest.fn().mockResolvedValue({}) },
    };
    realtime = { emit: jest.fn() };
    service = new AnnouncementsService({ persistence: prisma } as never, realtime as never);
  });

  describe('findActive', () => {
    it('returns [] without querying for a user with no visibility', async () => {
      const result = await service.findActive({ ...user, systemRole: SystemRole.SUPER_ADMIN });
      expect(result).toEqual({ announcements: [] });
      expect(prisma.announcement.findMany).not.toHaveBeenCalled();
    });

    it('maps isRead and isAcknowledged from the user receipt, newest publishAt first', async () => {
      prisma.announcement.findMany.mockResolvedValue([
        row({ receipts: [{ readAt: new Date(), acknowledgedAt: null }] }),
        row({ id: 'x', receipts: [{ readAt: new Date(), acknowledgedAt: new Date() }] }),
        row({ id: 'y' }),
      ]);
      const { announcements } = await service.findActive(user);
      expect(announcements.map((a) => [a.isRead, a.isAcknowledged])).toEqual([
        [true, false],
        [true, true],
        [false, false],
      ]);
      expect(prisma.announcement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ include: { receipts: { where: { userId: 5 } } }, orderBy: { publishAt: 'desc' } }),
      );
    });
  });

  describe('read', () => {
    it('rejects an invalid id with 400', async () => {
      await expect(service.read(user, 'nope')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('404s when not visible, with no write or emit', async () => {
      prisma.announcement.findFirst.mockResolvedValue(null);
      await expect(service.read(user, ID)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.announcementReceipt.upsert).not.toHaveBeenCalled();
      expect(realtime.emit).not.toHaveBeenCalled();
    });

    it('404s for a user with no visibility', async () => {
      await expect(service.read({ ...user, companyId: null }, ID)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.announcement.findFirst).not.toHaveBeenCalled();
    });

    it('upserts the receipt with readAt and emits to the user room', async () => {
      await service.read(user, ID);
      expect(prisma.announcement.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: ID, status: 'PUBLISHED' }) }));
      expect(prisma.announcementReceipt.upsert).toHaveBeenCalledWith({
        where: { announcementId_userId: { announcementId: ID, userId: 5 } },
        create: { announcementId: ID, userId: 5, readAt: expect.any(Date) },
        update: { readAt: expect.any(Date) },
      });
      expect(realtime.emit).toHaveBeenCalledWith('user:5', 'announcements.changed');
    });
  });

  describe('acknowledge', () => {
    it.each([AnnouncementSeverity.INFO, AnnouncementSeverity.WARNING])('rejects %s with 400', async (severity) => {
      prisma.announcement.findFirst.mockResolvedValue(row({ severity }));
      await expect(service.acknowledge(user, ID)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.announcementReceipt.upsert).not.toHaveBeenCalled();
    });

    it('404s when not visible', async () => {
      prisma.announcement.findFirst.mockResolvedValue(null);
      await expect(service.acknowledge(user, ID)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('sets readAt and acknowledgedAt and emits', async () => {
      await service.acknowledge(user, ID);
      expect(prisma.announcementReceipt.upsert).toHaveBeenCalledWith({
        where: { announcementId_userId: { announcementId: ID, userId: 5 } },
        create: { announcementId: ID, userId: 5, readAt: expect.any(Date), acknowledgedAt: expect.any(Date) },
        update: { readAt: expect.any(Date), acknowledgedAt: expect.any(Date) },
      });
      expect(realtime.emit).toHaveBeenCalledWith('user:5', 'announcements.changed');
    });
  });
});
