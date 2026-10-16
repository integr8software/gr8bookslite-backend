import type { TransactionAuditRecord } from '../../../common/audit/transaction-audit-context';
import { activePersistenceOptions } from '../../../prisma/persistence-target';
import { ConflictException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '#gr8neo/prisma/core';
import { CorePrismaService } from '../../../prisma/core-prisma.service';

export interface BooksAuditDelivery {
  id: string;
  companyId: number;
  actorUserId: number;
  entityType: string;
  entityId: string;
  action: string;
  metadata: Prisma.InputJsonObject;
  createdAt: Date;
}

export const BooksAuditDeliveryMetadataKey = '_booksAuditDelivery';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`)
      .join(',')}}`;
  }
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new Error('Audit metadata must contain JSON values.');
  return serialized;
}

/** Synchronous Core commit, idempotent across retry/concurrent delivery, no new Core table. */
@Injectable()
export class BooksAuditDeliveryService {
  constructor(private readonly prisma: CorePrismaService) {}

  /** Transitional single-database path only: Core owns this SQL; it executes on
   * the caller's existing Books transaction so legacy audit atomicity is retained.
   * Independent database mode must use the durable outbox and deliver() instead.
   */
  async recordWithinLegacyTransaction(
    tx: { $executeRaw(query: TemplateStringsArray | Prisma.Sql, ...values: any[]): Prisma.PrismaPromise<number> },
    event: TransactionAuditRecord,
  ): Promise<void> {
    if (activePersistenceOptions('books').target !== 'legacy') throw new Error('Legacy audit SQL is forbidden for independent databases.');
    const timestamp = event.createdAt ? Prisma.sql`${event.createdAt}` : Prisma.sql`CURRENT_TIMESTAMP`;
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO audit_logs (company_id, actor_user_id, entity_type, entity_id, action, metadata, created_at)
      VALUES (${event.companyId}, ${event.actorUserId}, ${event.entityType}, ${event.entityId}, ${event.action}, ${JSON.stringify(event.metadata)}::jsonb, ${timestamp})
    `);
  }

  async deliver(event: BooksAuditDelivery): Promise<bigint> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(event.id) ||
      !Number.isSafeInteger(event.companyId) ||
      event.companyId <= 0 ||
      !Number.isSafeInteger(event.actorUserId) ||
      event.actorUserId <= 0 ||
      !event.entityType ||
      !event.entityId ||
      !event.action ||
      !Number.isFinite(event.createdAt.getTime()) ||
      Object.hasOwn(event.metadata, BooksAuditDeliveryMetadataKey)
    ) {
      throw new Error('Invalid Books audit delivery.');
    }
    event = { ...event, id: event.id.toLowerCase() };
    const digest = createHash('sha256')
      .update(
        canonical({
          id: event.id,
          companyId: event.companyId,
          actorUserId: event.actorUserId,
          entityType: event.entityType,
          entityId: event.entityId,
          action: event.action,
          metadata: event.metadata,
          createdAt: event.createdAt.toISOString(),
        }),
      )
      .digest('hex');
    const lock = BigInt.asIntN(64, BigInt(`0x${createHash('sha256').update(`books-audit:${event.id}`).digest('hex').slice(0, 16)}`));
    return this.prisma.client.$transaction(
      async (tx) => {
        // Transaction-scoped lock serializes deliveries of the same durable event ID.
        // Cast void to text so Prisma's raw result decoder never encounters PostgreSQL void.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(${lock})::text`;
        const existing = await tx.auditLog.findFirst({
          where: { metadata: { path: [BooksAuditDeliveryMetadataKey, 'id'], equals: event.id } },
          select: { id: true, metadata: true },
        });
        if (existing) {
          const metadata = existing.metadata as { [BooksAuditDeliveryMetadataKey]?: { digest?: string } } | null;
          if (metadata?.[BooksAuditDeliveryMetadataKey]?.digest !== digest)
            throw new ConflictException('Audit event identity was reused with different content.');
          return existing.id;
        }
        const record = await tx.auditLog.create({
          data: {
            companyId: event.companyId,
            actorUserId: event.actorUserId,
            entityType: event.entityType,
            entityId: event.entityId,
            action: event.action,
            metadata: { ...event.metadata, [BooksAuditDeliveryMetadataKey]: { id: event.id, digest } },
            createdAt: event.createdAt,
          },
          select: { id: true },
        });
        return record.id;
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }
}
