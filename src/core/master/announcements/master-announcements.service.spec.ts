import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AnnouncementCompanyScope, AnnouncementRecipientScope, AnnouncementSeverity, AnnouncementStatus } from '#gr8neo/prisma/core';
import { MasterAnnouncementsService } from './master-announcements.service';

describe('MasterAnnouncementsService', () => {
  const HOUR = 3_600_000;
  const inHours = (h: number) => new Date(Date.now() + h * HOUR);
  const ID = '11111111-1111-1111-1111-111111111111';

  let service: MasterAnnouncementsService;
  let prisma: {
    $transaction: jest.Mock;
    announcement: { findUnique: jest.Mock; findMany: jest.Mock; create: jest.Mock; update: jest.Mock; delete: jest.Mock };
    company: { findMany: jest.Mock };
    auditLog: { create: jest.Mock };
  };
  let realtime: { emit: jest.Mock };

  const record = (overrides: Record<string, unknown> = {}) => ({
    id: ID,
    title: 'Maintenance',
    body: 'Down tonight',
    severity: AnnouncementSeverity.INFO,
    companyScope: AnnouncementCompanyScope.ALL,
    recipientScope: AnnouncementRecipientScope.ALL_ACCOUNTS,
    status: AnnouncementStatus.DRAFT,
    publishAt: null,
    expiresAt: inHours(48),
    createdById: 1,
    updatedById: null,
    createdAt: new Date('2026-11-26T00:00:00Z'),
    updatedAt: null,
    companies: [] as { companyId: number }[],
    ...overrides,
  });

  const createDto = (overrides: Record<string, unknown> = {}) => ({
    title: 'Maintenance',
    body: 'Down tonight',
    severity: AnnouncementSeverity.INFO,
    companyScope: AnnouncementCompanyScope.ALL,
    recipientScope: AnnouncementRecipientScope.ALL_ACCOUNTS,
    expiresAt: inHours(48).toISOString(),
    ...overrides,
  });

  const admin = { id: 9 } as never;

  beforeEach(() => {
    prisma = {
      $transaction: jest.fn(),
      announcement: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn().mockResolvedValue({}) },
      company: { findMany: jest.fn().mockResolvedValue([]) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
    prisma.announcement.update.mockImplementation(({ data }: { data: { companies?: { create: { companyId: number }[] } } }) =>
      Promise.resolve(record({ ...data, companies: data.companies?.create ?? [] })),
    );
    realtime = { emit: jest.fn() };
    service = new MasterAnnouncementsService({ persistence: prisma as never } as never, realtime as never);
  });

  const auditAction = () => (prisma.auditLog.create.mock.calls[0][0] as { data: { action: string } }).data;

  describe('create', () => {
    it('creates a draft, writes an audit row and does not emit', async () => {
      prisma.announcement.create.mockResolvedValue(record());

      const result = await service.create(admin, createDto());

      expect(prisma.announcement.create.mock.calls[0][0].data).toMatchObject({ status: AnnouncementStatus.DRAFT, createdById: 9 });
      expect(auditAction()).toMatchObject({ action: 'CREATE', entityType: 'ANNOUNCEMENT', entityId: ID, companyId: null, actorUserId: 9 });
      expect(result.state).toBe('DRAFT');
      expect(realtime.emit).not.toHaveBeenCalled();
    });

    it('rejects SELECTED with no companies', async () => {
      await expect(service.create(admin, createDto({ companyScope: 'SELECTED', companyIds: [] }) as never)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.create(admin, createDto({ companyScope: 'SELECTED' }) as never)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.announcement.create).not.toHaveBeenCalled();
    });

    it('rejects unknown company ids', async () => {
      prisma.company.findMany.mockResolvedValue([{ id: 1 }]);

      await expect(service.create(admin, createDto({ companyScope: 'SELECTED', companyIds: [1, 2] }) as never)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.announcement.create).not.toHaveBeenCalled();
    });

    it('stores the selected companies', async () => {
      prisma.company.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }]);
      prisma.announcement.create.mockResolvedValue(record({ companyScope: 'SELECTED', companies: [{ companyId: 1 }, { companyId: 2 }] }));

      const result = await service.create(admin, createDto({ companyScope: 'SELECTED', companyIds: [1, 2] }));

      expect(prisma.announcement.create.mock.calls[0][0].data.companies).toEqual({ create: [{ companyId: 1 }, { companyId: 2 }] });
      expect(result.companyIds).toEqual([1, 2]);
    });
  });

  describe('update', () => {
    it('rejects an archived announcement', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ status: AnnouncementStatus.ARCHIVED }));

      await expect(service.update(admin, ID, { title: 'x' })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects switching to SELECTED without companies', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record());

      await expect(service.update(admin, ID, { companyScope: AnnouncementCompanyScope.SELECTED })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.update(admin, ID, { companyScope: AnnouncementCompanyScope.SELECTED, companyIds: [] })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects unknown company ids', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record());
      prisma.company.findMany.mockResolvedValue([]);

      await expect(service.update(admin, ID, { companyScope: AnnouncementCompanyScope.SELECTED, companyIds: [5] })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('returns 404 for a missing announcement', async () => {
      prisma.announcement.findUnique.mockResolvedValue(null);

      await expect(service.update(admin, ID, { title: 'x' })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('edits a draft with an audit row and no emit', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record());

      await service.update(admin, ID, { title: 'New' });

      expect(auditAction()).toMatchObject({ action: 'UPDATE', entityType: 'ANNOUNCEMENT' });
      expect(realtime.emit).not.toHaveBeenCalled();
    });

    it('rejects a null title or body instead of throwing a TypeError', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record());

      await expect(service.update(admin, ID, { title: null } as never)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.update(admin, ID, { body: null } as never)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects publishAt on a draft', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record());

      await expect(service.update(admin, ID, { publishAt: inHours(1).toISOString() })).rejects.toBeInstanceOf(BadRequestException);
    });

    it('emits when a published announcement is edited, and clears the old company set', async () => {
      prisma.company.findMany.mockResolvedValue([{ id: 2 }]);
      prisma.announcement.findUnique.mockResolvedValue(
        record({ status: AnnouncementStatus.PUBLISHED, publishAt: inHours(-1), companyScope: 'SELECTED', companies: [{ companyId: 1 }] }),
      );

      await service.update(admin, ID, { companyIds: [2] });

      expect(prisma.announcement.update.mock.calls[0][0].data.companies).toEqual({ deleteMany: {}, create: [{ companyId: 2 }] });
      expect(realtime.emit).toHaveBeenCalledWith(['company:2', 'company:1'], 'announcements.changed');
    });

    it('emits to the platform room when a published ALL announcement is edited', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ status: AnnouncementStatus.PUBLISHED, publishAt: inHours(-1) }));

      await service.update(admin, ID, { title: 'New' });

      expect(realtime.emit).toHaveBeenCalledWith(['platform'], 'announcements.changed');
    });

    it('rejects a published edit that expires in the past or before publishAt', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ status: AnnouncementStatus.PUBLISHED, publishAt: inHours(-1) }));

      await expect(service.update(admin, ID, { expiresAt: inHours(-1).toISOString() })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.update(admin, ID, { publishAt: inHours(10).toISOString(), expiresAt: inHours(5).toISOString() })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(realtime.emit).not.toHaveBeenCalled();
    });

    it('allows extending an expired published announcement', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ status: AnnouncementStatus.PUBLISHED, publishAt: inHours(-5), expiresAt: inHours(-1) }));

      await service.update(admin, ID, { expiresAt: inHours(24).toISOString() });

      expect(realtime.emit).toHaveBeenCalledTimes(1);
    });
  });

  describe('publish', () => {
    it('rejects expiresAt <= publishAt', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ expiresAt: inHours(5) }));

      await expect(service.publish(admin, ID, { publishAt: inHours(10).toISOString() })).rejects.toBeInstanceOf(BadRequestException);
      expect(realtime.emit).not.toHaveBeenCalled();
    });

    it('rejects expiresAt <= now', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ expiresAt: inHours(-1) }));

      await expect(service.publish(admin, ID, {})).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects anything that is not a draft', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ status: AnnouncementStatus.PUBLISHED }));

      await expect(service.publish(admin, ID, {})).rejects.toBeInstanceOf(BadRequestException);
    });

    it('defaults publishAt to now, audits and emits', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record());

      const before = Date.now();
      await service.publish(admin, ID, {});

      const data = prisma.announcement.update.mock.calls[0][0].data;
      expect(data.status).toBe(AnnouncementStatus.PUBLISHED);
      expect((data.publishAt as Date).getTime()).toBeGreaterThanOrEqual(before);
      expect(auditAction()).toMatchObject({ action: 'PUBLISH', entityType: 'ANNOUNCEMENT' });
      expect(realtime.emit).toHaveBeenCalledWith(['platform'], 'announcements.changed');
    });

    it('accepts a past publishAt as live immediately', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record());

      await service.publish(admin, ID, { publishAt: inHours(-3).toISOString() });

      expect(prisma.announcement.update).toHaveBeenCalled();
    });
  });

  describe('unpublish', () => {
    it('rejects a live announcement', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ status: AnnouncementStatus.PUBLISHED, publishAt: inHours(-1) }));

      await expect(service.unpublish(admin, ID)).rejects.toBeInstanceOf(BadRequestException);
      expect(realtime.emit).not.toHaveBeenCalled();
    });

    it('returns a scheduled announcement to draft, audits and emits', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ status: AnnouncementStatus.PUBLISHED, publishAt: inHours(2) }));

      await service.unpublish(admin, ID);

      expect(prisma.announcement.update.mock.calls[0][0].data).toMatchObject({ status: AnnouncementStatus.DRAFT, publishAt: null });
      expect(auditAction()).toMatchObject({ action: 'UNPUBLISH', entityType: 'ANNOUNCEMENT' });
      expect(realtime.emit).toHaveBeenCalledWith(['platform'], 'announcements.changed');
    });
  });

  describe('archive', () => {
    it('archives, audits and emits', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ status: AnnouncementStatus.PUBLISHED, publishAt: inHours(-1) }));

      await service.archive(admin, ID);

      expect(prisma.announcement.update.mock.calls[0][0].data).toMatchObject({ status: AnnouncementStatus.ARCHIVED });
      expect(auditAction()).toMatchObject({ action: 'ARCHIVE', entityType: 'ANNOUNCEMENT' });
      expect(realtime.emit).toHaveBeenCalledWith(['platform'], 'announcements.changed');
    });

    it.each([AnnouncementStatus.ARCHIVED, AnnouncementStatus.DRAFT])('rejects a %s announcement without emitting', async (status) => {
      prisma.announcement.findUnique.mockResolvedValue(record({ status }));

      await expect(service.archive(admin, ID)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.announcement.update).not.toHaveBeenCalled();
      expect(realtime.emit).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('deletes a live announcement, audits and emits', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record({ status: AnnouncementStatus.PUBLISHED, publishAt: inHours(-1) }));

      await service.remove(admin, ID);

      expect(prisma.announcement.delete).toHaveBeenCalledWith({ where: { id: ID } });
      expect(auditAction()).toMatchObject({ action: 'DELETE', entityType: 'ANNOUNCEMENT' });
      expect(realtime.emit).toHaveBeenCalledWith(['platform'], 'announcements.changed');
    });

    it('deletes a draft without emitting', async () => {
      prisma.announcement.findUnique.mockResolvedValue(record());

      await service.remove(admin, ID);

      expect(prisma.announcement.delete).toHaveBeenCalled();
      expect(realtime.emit).not.toHaveBeenCalled();
    });

    it('returns 404 for a missing announcement', async () => {
      prisma.announcement.findUnique.mockResolvedValue(null);

      await expect(service.remove(admin, ID)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.announcement.delete).not.toHaveBeenCalled();
    });
  });

  describe('list and get', () => {
    it('lists newest first and applies the state filter', async () => {
      prisma.announcement.findMany.mockResolvedValue([record()]);

      const result = await service.list('LIVE');

      const args = prisma.announcement.findMany.mock.calls[0][0];
      expect(args.orderBy).toEqual({ createdAt: 'desc' });
      expect(args.where).toMatchObject({ status: AnnouncementStatus.PUBLISHED });
      expect(result).toHaveLength(1);
    });

    it('lists everything without a filter', async () => {
      prisma.announcement.findMany.mockResolvedValue([]);

      await service.list();

      expect(prisma.announcement.findMany.mock.calls[0][0].where).toBeUndefined();
    });

    it('returns 404 for a missing announcement', async () => {
      prisma.announcement.findUnique.mockResolvedValue(null);

      await expect(service.get(ID)).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
