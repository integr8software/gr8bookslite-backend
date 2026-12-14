import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AnnouncementCompanyScope, AnnouncementStatus, Prisma } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { RealtimeService } from '../../realtime/realtime.service';
import type { CreateMasterAnnouncementDto } from './dto/create-master-announcement.dto';
import type { PublishMasterAnnouncementDto } from './dto/publish-master-announcement.dto';
import type { UpdateMasterAnnouncementDto } from './dto/update-master-announcement.dto';
import { mapMasterAnnouncement, masterAnnouncementInclude, type MasterAnnouncementRecord } from './mappers/MasterAnnouncement.mapper';
import { AnnouncementDerivedState, buildAnnouncementStateWhere, getAnnouncementRooms } from './utils/announcement-state.util';

type Tx = Prisma.TransactionClient;
type AuditAction = 'CREATE' | 'UPDATE' | 'PUBLISH' | 'UNPUBLISH' | 'ARCHIVE' | 'DELETE';

@Injectable()
export class MasterAnnouncementsService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: CorePrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async list(state?: AnnouncementDerivedState) {
    const now = new Date();
    const rows = await this.prisma.announcement.findMany({
      where: state ? buildAnnouncementStateWhere(state, now) : undefined,
      include: masterAnnouncementInclude,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => mapMasterAnnouncement(row, now));
  }

  async get(id: string) {
    const row = await this.prisma.announcement.findUnique({ where: { id }, include: masterAnnouncementInclude });
    if (!row) throw new NotFoundException('Announcement not found.');
    return mapMasterAnnouncement(row, new Date());
  }

  async create(user: AuthUser, dto: CreateMasterAnnouncementDto) {
    const row = await this.prisma.$transaction(async (tx) => {
      const companyIds = await this.resolveCompanyIds(tx, dto.companyScope, dto.companyIds);
      const created = await tx.announcement.create({
        data: {
          title: dto.title.trim(),
          body: dto.body.trim(),
          severity: dto.severity,
          companyScope: dto.companyScope,
          recipientScope: dto.recipientScope,
          expiresAt: new Date(dto.expiresAt),
          status: AnnouncementStatus.DRAFT,
          createdById: user.id,
          companies: { create: companyIds.map((companyId) => ({ companyId })) },
        },
        include: masterAnnouncementInclude,
      });
      await this.audit(tx, user, 'CREATE', created.id, { title: created.title });
      return created;
    });
    return mapMasterAnnouncement(row, new Date());
  }

  async update(user: AuthUser, id: string, dto: UpdateMasterAnnouncementDto) {
    const { before, after } = await this.prisma.$transaction(async (tx) => {
      const existing = await this.load(tx, id);
      if (existing.status === AnnouncementStatus.ARCHIVED) throw new BadRequestException('An archived announcement cannot be edited.');
      // PartialType makes null pass validation; title and body are required columns.
      if (dto.title === null || dto.body === null) throw new BadRequestException('title and body cannot be null.');
      const isPublished = existing.status === AnnouncementStatus.PUBLISHED;
      if (dto.publishAt && !isPublished) throw new BadRequestException('publishAt is set when publishing a draft.');

      const companyScope = dto.companyScope ?? existing.companyScope;
      const companyIds = await this.resolveCompanyIds(tx, companyScope, dto.companyIds ?? existing.companies.map((c) => c.companyId));
      const publishAt = dto.publishAt ? new Date(dto.publishAt) : existing.publishAt;
      const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : existing.expiresAt;
      if (isPublished) this.assertWindow(publishAt ?? new Date(), expiresAt);

      const updated = await tx.announcement.update({
        where: { id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.body !== undefined ? { body: dto.body.trim() } : {}),
          ...(dto.severity ? { severity: dto.severity } : {}),
          ...(dto.recipientScope ? { recipientScope: dto.recipientScope } : {}),
          companyScope,
          publishAt,
          expiresAt,
          updatedById: user.id,
          ...(dto.companyScope || dto.companyIds ? { companies: { deleteMany: {}, create: companyIds.map((companyId) => ({ companyId })) } } : {}),
        },
        include: masterAnnouncementInclude,
      });
      await this.audit(tx, user, 'UPDATE', id, { fields: Object.keys(dto) });
      return { before: isPublished ? existing : null, after: updated };
    });

    // Draft edits are invisible to users; a published edit also reaches the audience it just left.
    if (before) this.emitChanged(after, before);
    return mapMasterAnnouncement(after, new Date());
  }

  async publish(user: AuthUser, id: string, dto: PublishMasterAnnouncementDto) {
    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await this.load(tx, id);
      if (existing.status !== AnnouncementStatus.DRAFT) throw new BadRequestException('Only a draft can be published.');
      const publishAt = dto.publishAt ? new Date(dto.publishAt) : new Date();
      this.assertWindow(publishAt, existing.expiresAt);

      const updated = await tx.announcement.update({
        where: { id },
        data: { status: AnnouncementStatus.PUBLISHED, publishAt, updatedById: user.id },
        include: masterAnnouncementInclude,
      });
      await this.audit(tx, user, 'PUBLISH', id, { publishAt: publishAt.toISOString() });
      return updated;
    });
    this.emitChanged(row);
    return mapMasterAnnouncement(row, new Date());
  }

  async unpublish(user: AuthUser, id: string) {
    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await this.load(tx, id);
      if (existing.status !== AnnouncementStatus.PUBLISHED || !existing.publishAt || existing.publishAt <= new Date()) {
        throw new BadRequestException('Only a scheduled announcement can be unpublished.');
      }
      const updated = await tx.announcement.update({
        where: { id },
        data: { status: AnnouncementStatus.DRAFT, publishAt: null, updatedById: user.id },
        include: masterAnnouncementInclude,
      });
      await this.audit(tx, user, 'UNPUBLISH', id);
      return updated;
    });
    this.emitChanged(row);
    return mapMasterAnnouncement(row, new Date());
  }

  async archive(user: AuthUser, id: string) {
    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await this.load(tx, id);
      if (existing.status !== AnnouncementStatus.PUBLISHED) throw new BadRequestException('Only a published announcement can be archived.');
      const updated = await tx.announcement.update({
        where: { id },
        data: { status: AnnouncementStatus.ARCHIVED, updatedById: user.id },
        include: masterAnnouncementInclude,
      });
      await this.audit(tx, user, 'ARCHIVE', id);
      return updated;
    });
    this.emitChanged(row);
    return mapMasterAnnouncement(row, new Date());
  }

  /** Hard delete in any state; companies and receipts cascade. */
  async remove(user: AuthUser, id: string) {
    const row = await this.prisma.$transaction(async (tx) => {
      const existing = await this.load(tx, id);
      await tx.announcement.delete({ where: { id } });
      await this.audit(tx, user, 'DELETE', id, { title: existing.title, status: existing.status });
      return existing;
    });
    // Drafts were never visible; anything published may be on a user's screen.
    if (row.status !== AnnouncementStatus.DRAFT) this.emitChanged(row);
  }

  private async load(tx: Tx, id: string) {
    const row = await tx.announcement.findUnique({ where: { id }, include: masterAnnouncementInclude });
    if (!row) throw new NotFoundException('Announcement not found.');
    return row;
  }

  private assertWindow(publishAt: Date, expiresAt: Date) {
    if (expiresAt <= new Date()) throw new BadRequestException('expiresAt must be in the future.');
    if (expiresAt <= publishAt) throw new BadRequestException('expiresAt must be later than publishAt.');
  }

  /** ALL carries no company rows; SELECTED needs at least one and every id must exist. */
  private async resolveCompanyIds(tx: Tx, scope: AnnouncementCompanyScope, companyIds: number[] | undefined) {
    if (scope === AnnouncementCompanyScope.ALL) return [];
    const ids = [...new Set(companyIds ?? [])];
    if (!ids.length) throw new BadRequestException('Select at least one company.');
    const found = await tx.company.findMany({ where: { id: { in: ids } }, select: { id: true } });
    const known = new Set(found.map((c) => c.id));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length) throw new BadRequestException(`Unknown company ids: ${unknown.join(', ')}.`);
    return ids;
  }

  private audit(tx: Tx, user: AuthUser, action: AuditAction, entityId: string, metadata?: Prisma.InputJsonObject) {
    return tx.auditLog.create({ data: { actorUserId: user.id, companyId: null, action, entityType: 'ANNOUNCEMENT', entityId, metadata } });
  }

  private emitChanged(current: MasterAnnouncementRecord, previous?: MasterAnnouncementRecord) {
    const toRooms = (a: MasterAnnouncementRecord) => getAnnouncementRooms({ companyScope: a.companyScope, companyIds: a.companies.map((c) => c.companyId) });
    const rooms = [...new Set([...toRooms(current), ...(previous ? toRooms(previous) : [])])];
    this.realtime.emit(rooms, 'announcements.changed');
  }
}
