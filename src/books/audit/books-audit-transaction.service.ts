import { PermissionAction } from '../../common/enums/permission-action.enum';
import { createHash, randomUUID } from 'node:crypto';
import { financialRequestKey } from './financial-request-context';
import { encodeFinancialReplay, decodeFinancialReplay, financialRequestFingerprint } from './financial-replay-value';
import { activePersistenceOptions } from '../../prisma/persistence-target';
import { captureTransactionAudit } from '../../common/audit/transaction-audit-context';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import type { BooksAuditOutbox, Prisma } from '#gr8neo/prisma/books';
import { BooksPrismaService } from '../../prisma/books-prisma.service';
import { BooksContextService, assertCoreVerifiedBooksContext, type CoreVerifiedBooksContext } from '../../core/access/books-context.service';
import { BooksAuditDeliveryMetadataKey, BooksAuditDeliveryService } from '../../core/workspace/audit-logs/books-audit-delivery.service';

const FinancialContextMetadataKey = '_booksFinancialContext';

export interface BooksFinancialAuditEvent {
  entityType: string;
  entityId: bigint | number | string;
  action: string;
  metadata: Prisma.InputJsonObject;
  /** Preserve an existing financial event timestamp when supplied by the caller. */
  createdAt?: Date;
}

/** Books financial transactions with legacy atomic audit or independent durable delivery. */
@Injectable()
export class BooksAuditTransactionService {
  constructor(
    private readonly prisma: BooksPrismaService,
    private readonly delivery: BooksAuditDeliveryService,
    @Optional() private readonly contexts?: BooksContextService,
  ) {}

  async run<T>(
    user: AuthUser,
    moduleCode: string,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { companyUnitId?: number; maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<T> {
    if (!this.contexts) throw new Error('Core authorization context provider is required.');
    const transactionOptions = { maxWait: options?.maxWait, timeout: options?.timeout, isolationLevel: options?.isolationLevel };
    if (activePersistenceOptions('books').target === 'legacy') {
      const context = this.contexts.legacyFinancialIdentity(user);
      return this.prisma.persistence.$transaction(async (tx) => {
        const events: Parameters<BooksAuditDeliveryService['recordWithinLegacyTransaction']>[1][] = [];
        const result = await captureTransactionAudit(
          tx,
          (event) => {
            if (event.companyId !== context.companyId || event.actorUserId !== context.userId)
              throw new Error('Audit actor/company does not match verified context.');
            events.push(event);
          },
          () => operation(tx),
        );
        if (!events.length) throw new Error('A financial transaction must record at least one audit event.');
        for (const event of events) await this.delivery.recordWithinLegacyTransaction(tx, event);
        return result;
      }, transactionOptions);
    }
    const context = await this.contexts.resolveForAuthorizedOperation(user, moduleCode, undefined, options?.companyUnitId);
    return this.execute(
      context,
      (tx, audit) =>
        captureTransactionAudit(
          tx,
          (event) => {
            if (event.companyId !== context.companyId || event.actorUserId !== context.userId)
              throw new Error('Audit actor/company does not match verified context.');
            audit(event);
          },
          () => operation(tx),
        ),
      transactionOptions,
    );
  }

  /** The key is required ONLY after independent-database mode is enabled. */
  async create<T>(
    user: AuthUser,
    moduleCode: string,
    payload: unknown,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { companyUnitId?: number; idempotencyKey?: string; maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<T> {
    const transactionOptions = { maxWait: options?.maxWait, timeout: options?.timeout, isolationLevel: options?.isolationLevel };
    if (activePersistenceOptions('books').target === 'legacy') return this.run(user, moduleCode, operation, transactionOptions);
    if (!this.contexts) throw new Error('Core authorization context provider is required.');
    const context = await this.contexts.resolveForAuthorizedOperation(user, moduleCode, PermissionAction.CREATE);
    const key = options?.idempotencyKey ?? financialRequestKey();
    if (typeof key !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
      throw new BadRequestException('A UUID Idempotency-Key is required for independent-database financial CREATE operations.');
    }
    const identity = { companyId: context.companyId, actorUserId: context.userId, operation: `${moduleCode}:create`, idempotencyKey: key.toLowerCase() };
    const fingerprint = financialRequestFingerprint(payload);
    const lock = BigInt.asIntN(64, BigInt(`0x${createHash('sha256').update(JSON.stringify(identity)).digest('hex').slice(0, 16)}`));
    let committed: { result: T; ids: string[] };
    try {
      committed = await this.prisma.client.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(${lock})::text`;
          const replay = await this.loadCreateReceipt<T>(tx, context, identity, fingerprint);
          if (replay) return replay;
          if (options?.companyUnitId !== undefined && !context.companyUnitIds.includes(options.companyUnitId))
            throw new ForbiddenException('Financial branch is outside the verified scope.');
          const operationId = randomUUID();
          // Claim the database UNIQUE key BEFORE financial work. This row remains
          // uncommitted, is finalized as the first real audit event, and rolls back
          // with all financial writes on any failure. It is never a separate event.
          await tx.booksAuditOutbox.create({
            data: {
              id: operationId,
              operationId,
              ...identity,
              moduleCode,
              requestFingerprint: fingerprint,
              entityType: moduleCode,
              entityId: operationId,
              action: 'CREATE',
              metadata: {},
            },
            select: { id: true },
          });
          const events: Parameters<BooksAuditDeliveryService['recordWithinLegacyTransaction']>[1][] = [];
          const result = await captureTransactionAudit(
            tx,
            (event) => {
              if (
                event.companyId !== context.companyId ||
                event.actorUserId !== context.userId ||
                !event.entityType ||
                !event.entityId ||
                !event.action ||
                Object.hasOwn(event.metadata, BooksAuditDeliveryMetadataKey) ||
                Object.hasOwn(event.metadata, FinancialContextMetadataKey)
              )
                throw new Error('Financial audit does not match verified context.');
              events.push(event);
            },
            () => operation(tx),
          );
          if (!events.length) throw new Error('A financial CREATE must record at least one audit event.');
          const replayResult = encodeFinancialReplay(result);
          const ids: string[] = [operationId];
          for (const [index, event] of events.entries()) {
            const data = {
              entityType: event.entityType,
              entityId: event.entityId,
              action: event.action,
              metadata: {
                ...event.metadata,
                module: event.metadata.module ?? moduleCode,
                ...(index === 0 && options?.companyUnitId !== undefined ? { [FinancialContextMetadataKey]: { companyUnitId: options.companyUnitId } } : {}),
              },
              ...(event.createdAt ? { createdAt: event.createdAt } : {}),
            };
            if (index === 0) {
              await tx.booksAuditOutbox.update({ where: { id: operationId }, data: { ...data, replayResult, eventCount: events.length } });
            } else {
              const row = await tx.booksAuditOutbox.create({
                data: { ...data, id: randomUUID(), operationId, companyId: context.companyId, actorUserId: context.userId, moduleCode },
                select: { id: true },
              });
              ids.push(row.id);
            }
          }
          return { result, ids };
        },
        { ...transactionOptions, isolationLevel: options?.isolationLevel ?? 'ReadCommitted' },
      );
    } catch (error) {
      // A Serializable snapshot can predate a waiting advisory lock. Its UNIQUE
      // claim then fails before financial work; inspect a fresh snapshot only.
      // Also recover an uncertain commit acknowledgment. NEVER rerun operation().
      const replay = await this.loadCreateReceipt<T>(this.prisma.client, context, identity, fingerprint);
      if (!replay) throw error;
      committed = replay;
    }
    try {
      await this.retryDelivery(context, committed.ids);
    } catch {
      throw new ServiceUnavailableException({
        message:
          'Books CREATE committed; audit delivery is pending. Retry this CREATE with the SAME Idempotency-Key to deliver audit and replay the original result.',
        auditEventIds: committed.ids,
        committed: true,
      });
    }
    return committed.result;
  }

  private async loadCreateReceipt<T>(
    client: Pick<Prisma.TransactionClient, 'booksAuditOutbox'>,
    context: CoreVerifiedBooksContext,
    identity: { companyId: number; actorUserId: number; operation: string; idempotencyKey: string },
    fingerprint: string,
  ): Promise<{ result: T; ids: string[] } | undefined> {
    const existing = await client.booksAuditOutbox.findUnique({ where: { companyId_actorUserId_operation_idempotencyKey: identity } });
    if (!existing) return undefined;
    const metadata = existing.metadata;
    if (metadata && typeof metadata === 'object' && !Array.isArray(metadata) && Object.hasOwn(metadata, FinancialContextMetadataKey)) {
      const identity = metadata[FinancialContextMetadataKey];
      if (
        !identity ||
        typeof identity !== 'object' ||
        Array.isArray(identity) ||
        typeof identity.companyUnitId !== 'number' ||
        !context.companyUnitIds.includes(identity.companyUnitId)
      ) {
        throw new ForbiddenException('Original financial branch is outside the verified scope.');
      }
    }
    if (existing.requestFingerprint !== fingerprint) throw new ConflictException('Idempotency-Key was already used with a different financial request.');
    if (!existing.operationId || !existing.eventCount || existing.replayResult === null || existing.moduleCode !== context.moduleCode)
      throw new Error('Incomplete financial replay receipt; manual reconciliation is required.');
    const events = await client.booksAuditOutbox.findMany({
      where: { companyId: context.companyId, actorUserId: context.userId, moduleCode: context.moduleCode, operationId: existing.operationId },
      select: { id: true },
      orderBy: { sequence: 'asc' },
    });
    if (events.length !== existing.eventCount) throw new Error('Financial audit batch is incomplete; manual reconciliation is required.');
    return { result: decodeFinancialReplay(existing.replayResult) as T, ids: events.map((event) => event.id) };
  }

  async execute<T>(
    context: CoreVerifiedBooksContext,
    operation: (tx: Prisma.TransactionClient, audit: (event: BooksFinancialAuditEvent) => void) => Promise<T>,
    options?: { maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel },
  ): Promise<T> {
    assertCoreVerifiedBooksContext(context);
    const committed = await this.prisma.client.$transaction(async (tx) => {
      const events: BooksFinancialAuditEvent[] = [];
      const result = await operation(tx, (event) => {
        if (
          !event.entityType ||
          !String(event.entityId) ||
          !event.action ||
          Object.hasOwn(event.metadata, BooksAuditDeliveryMetadataKey) ||
          (event.createdAt !== undefined && !Number.isFinite(event.createdAt.getTime()))
        )
          throw new Error('Invalid financial audit event.');
        events.push(event);
      });
      if (events.length === 0) throw new Error('A financial transaction must record at least one audit event.');
      const ids: string[] = [];
      for (const event of events) {
        const outbox = await tx.booksAuditOutbox.create({
          data: {
            ...(event.createdAt ? { createdAt: event.createdAt } : {}),
            companyId: context.companyId,
            actorUserId: context.userId,
            moduleCode: context.moduleCode,
            entityType: event.entityType,
            entityId: String(event.entityId),
            action: event.action,
            metadata: { ...event.metadata, module: event.metadata.module ?? context.moduleCode },
          },
          select: { id: true },
        });
        ids.push(outbox.id);
      }
      return { result, ids };
    }, options);
    try {
      await this.retryDelivery(context, committed.ids);
    } catch {
      throw new ServiceUnavailableException({
        message: 'Books transaction committed; required audit delivery is pending. Retry audit delivery, not the financial operation.',
        auditEventIds: committed.ids,
      });
    }
    return committed.result;
  }

  /** A repeated status request must not report success while its prior audit is pending. */
  async retryEntityAudits(user: AuthUser, moduleCode: string, entityType: string, entityId: bigint | number | string): Promise<void> {
    if (activePersistenceOptions('books').target === 'legacy') return;
    if (!this.contexts) throw new Error('Core authorization context provider is required.');
    const context = await this.contexts.resolveForAuthorizedOperation(user, moduleCode);
    const events = await this.prisma.client.booksAuditOutbox.findMany({
      where: { companyId: context.companyId, moduleCode, entityType, entityId: String(entityId), deliveredAt: null },
      orderBy: [{ createdAt: 'asc' }, { sequence: 'asc' }],
    });
    try {
      await this.deliverRecords(events);
    } catch {
      throw new ServiceUnavailableException({
        message: 'Books transaction committed; required audit delivery is pending. Retry audit delivery, not the financial operation.',
        committed: true,
        auditEventIds: events.map((event) => event.id),
      });
    }
  }

  /** Explicit authorized reconciliation; replays stored audit only, never financial/payment work. */
  async retryDelivery(context: CoreVerifiedBooksContext, ids: readonly string[]): Promise<void> {
    assertCoreVerifiedBooksContext(context);
    const expected = [...new Set(ids)];
    if (expected.length === 0) return;
    const records = await this.prisma.client.booksAuditOutbox.findMany({
      where: { companyId: context.companyId, id: { in: expected }, moduleCode: context.moduleCode },
      orderBy: [{ createdAt: 'asc' }, { sequence: 'asc' }],
    });
    if (records.length !== expected.length) throw new Error('Audit event is outside the authorized company/module scope or is missing.');
    await this.deliverRecords(records);
  }

  /** Operator-only command entry: caller must validate environment/confirmation before invocation. */
  async reconcilePending(scope: { companyId: number; moduleCode: string; limit: number }, apply: boolean) {
    if (
      !Number.isSafeInteger(scope.companyId) ||
      scope.companyId <= 0 ||
      !scope.moduleCode ||
      !Number.isSafeInteger(scope.limit) ||
      scope.limit < 1 ||
      scope.limit > 1000
    ) {
      throw new Error('Explicit company/module scope and a limit from 1 to 1000 are required.');
    }
    const records = await this.prisma.client.booksAuditOutbox.findMany({
      where: { companyId: scope.companyId, moduleCode: scope.moduleCode, deliveredAt: null },
      orderBy: [{ createdAt: 'asc' }, { sequence: 'asc' }],
      take: scope.limit,
    });
    if (apply) await this.deliverRecords(records);
    return records.map(({ id, companyId, moduleCode, entityType, entityId, action, createdAt }) => ({
      id,
      companyId,
      moduleCode,
      entityType,
      entityId,
      action,
      createdAt,
    }));
  }

  private async deliverRecords(records: BooksAuditOutbox[]): Promise<void> {
    for (const event of records) {
      if (event.idempotencyKey && (!event.replayResult || !event.eventCount)) throw new Error('Incomplete financial CREATE receipt must not be delivered.');
      if (event.deliveredAt) continue;
      if (event.metadata === null || typeof event.metadata !== 'object' || Array.isArray(event.metadata)) throw new Error('Invalid stored audit metadata.');
      await this.delivery.deliver({ ...event, metadata: event.metadata });
      // If acknowledgement fails, the durable event remains pending. Core delivery is idempotent.
      await this.prisma.client.booksAuditOutbox.update({ where: { id: event.id, companyId: event.companyId }, data: { deliveredAt: new Date() } });
    }
  }
}
