import { CreditMemoService } from '../general-journal/credit-memo/credit-memo.service';
import { FinancialRequestContextInterceptor } from './financial-request-context';
import { AppRole } from '../../common/enums/app-role.enum';
import { firstValueFrom, from } from 'rxjs';
import { BooksContextService, type CoreVerifiedBooksContext } from '../../core/access/books-context.service';
import { EntitlementService } from '../../common/access/entitlements/entitlement.service';
import { PermissionService } from '../../common/access/permissions/permission.service';
import { PermissionAction } from '../../common/enums/permission-action.enum';
import { writeCapturedTransactionAudit } from '../../common/audit/transaction-audit-context';
import { BooksAuditTransactionService } from './books-audit-transaction.service';
import { encodeFinancialReplay, decodeFinancialReplay, financialRequestFingerprint } from './financial-replay-value';
import { Prisma } from '#gr8neo/prisma/books';

const key = '416755de-cf05-4478-b844-f431165dd204';
const actor = { id: 7, companyId: 11 };
const payload = { amount: 123.45, partyId: '19' };

async function verified(companyId = 11, userId = 7, moduleCode = 'APV', unitIds = [22]): Promise<CoreVerifiedBooksContext> {
  const context = new BooksContextService(
    { resolve: jest.fn().mockResolvedValue({ user: { id: userId, systemRole: 'SUPER_ADMIN' }, membership: null }) } as never,
    new EntitlementService(),
    new PermissionService(),
    { persistence: { company: { findUnique: jest.fn().mockResolvedValue({ id: companyId, units: unitIds.map((id) => ({ id })) }) } } } as never,
  );
  return context.resolve({ sub: userId, companyId } as never, { moduleCode, permissionCode: moduleCode, action: PermissionAction.CREATE });
}

describe('financial CREATE idempotency (mock transactions, no PostgreSQL)', () => {
  const savedEnvironment = { ...process.env };
  beforeEach(() => {
    process.env.PRISMA_PERSISTENCE_MODE = 'domains';
    process.env.POSTGRES_URL = 'postgresql://test:test@localhost:5432';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/legacy_fixture';
  });
  afterEach(() => {
    process.env = { ...savedEnvironment };
  });

  async function fixture() {
    const rows = new Map<string, any>();
    const financialRows: any[] = [];
    let sequence = 0n;
    let staleNextRead = false;
    const receipt = (where: any) =>
      [...rows.values()].find((row) => Object.entries(where.companyId_actorUserId_operation_idempotencyKey).every(([field, value]) => row[field] === value)) ??
      null;
    let tail = Promise.resolve();
    const client = {
      $transaction: jest.fn().mockImplementation(async (operation) => {
        let unlock: (() => void) | undefined;
        const staged: any[] = [];
        const stagedFinancial: any[] = [];
        const tx = {
          $queryRaw: jest.fn().mockImplementation(async () => {
            const prior = tail;
            tail = new Promise<void>((resolve) => {
              unlock = resolve;
            });
            await prior;
            return [];
          }),
          $executeRaw: jest.fn().mockResolvedValue(1),
          cashVoucher: {
            create: jest.fn().mockImplementation(() => {
              const record = {
                id: BigInt(financialRows.length + 1),
                transactionNo: `APV-${financialRows.length + 1}`,
                amount: new Prisma.Decimal('123.45'),
                createdAt: new Date('2026-10-15T00:00:00Z'),
              };
              stagedFinancial.push(record);
              return record;
            }),
          },
          creditMemo: {
            create: jest.fn().mockImplementation(({ data }) => {
              const record = { ...data, id: BigInt(financialRows.length + 1), createdAt: new Date('2026-10-15T00:00:00Z') };
              stagedFinancial.push(record);
              return record;
            }),
          },
          party: { findFirst: jest.fn().mockResolvedValue(null) },
          booksAuditOutbox: {
            findUnique: jest.fn().mockImplementation(({ where }) => {
              if (staleNextRead) {
                staleNextRead = false;
                return null;
              }
              return receipt(where);
            }),
            findMany: jest
              .fn()
              .mockImplementation(({ where }) =>
                [...rows.values()].filter(
                  (row) =>
                    row.operationId === where.operationId &&
                    row.companyId === where.companyId &&
                    row.actorUserId === where.actorUserId &&
                    row.moduleCode === where.moduleCode,
                ),
              ),
            update: jest.fn().mockImplementation(({ where, data }) => {
              const record = staged.find((row) => row.id === where.id);
              if (!record) throw new Error('Missing staged claim.');
              Object.assign(record, data);
              return record;
            }),
            create: jest.fn().mockImplementation(({ data }) => {
              if (
                data.idempotencyKey &&
                [...rows.values(), ...staged].some(
                  (row) =>
                    row.companyId === data.companyId &&
                    row.actorUserId === data.actorUserId &&
                    row.operation === data.operation &&
                    row.idempotencyKey === data.idempotencyKey,
                )
              )
                throw Object.assign(new Error('Unique receipt key'), { code: 'P2002' });
              staged.push({ ...data, sequence: ++sequence, createdAt: data.createdAt ?? new Date(), deliveredAt: null });
              return { id: data.id };
            }),
          },
        };
        try {
          const result = await operation(tx);
          for (const row of staged) rows.set(row.id, row);
          financialRows.push(...stagedFinancial);
          return result;
        } finally {
          unlock?.();
        }
      }),
      booksAuditOutbox: {
        findUnique: jest.fn().mockImplementation(({ where }) => receipt(where)),
        findMany: jest
          .fn()
          .mockImplementation(({ where }) =>
            [...rows.values()].filter(
              (row) =>
                row.companyId === where.companyId &&
                row.moduleCode === where.moduleCode &&
                (where.actorUserId === undefined || row.actorUserId === where.actorUserId) &&
                (where.id ? where.id.in.includes(row.id) : row.operationId === where.operationId),
            ),
          ),
        update: jest.fn().mockImplementation(({ where, data }) => {
          Object.assign(rows.get(where.id), data);
          return rows.get(where.id);
        }),
      },
    };
    const delivery = { deliver: jest.fn().mockResolvedValue(1n), recordWithinLegacyTransaction: jest.fn().mockResolvedValue(undefined) };
    const contexts = {
      legacyFinancialIdentity: jest.fn().mockReturnValue({ companyId: 11, userId: 7 }),
      resolveForAuthorizedOperation: jest.fn().mockResolvedValue(await verified()),
    };
    const service = new BooksAuditTransactionService({ client, persistence: client } as never, delivery as never, contexts as never);
    const operation = jest.fn().mockImplementation(async (tx) => {
      const record = await tx.cashVoucher.create({ data: {} });
      writeCapturedTransactionAudit(tx, {
        companyId: 11,
        actorUserId: 7,
        entityType: 'Voucher',
        entityId: record.id.toString(),
        action: 'CREATE',
        metadata: { module: 'APV', referenceNo: record.transactionNo },
      });
      return { message: 'Created', voucher: record };
    });
    const create = (body = payload, idempotencyKey = key) => service.create(actor as never, 'APV', body, operation, { idempotencyKey });
    return {
      rows,
      financialRows,
      client,
      delivery,
      contexts,
      service,
      operation,
      create,
      staleSnapshot: () => {
        staleNextRead = true;
      },
    };
  }

  it('atomically stores the result and key on a real audit event, then replays the original number and types', async () => {
    const f = await fixture();
    const original = await f.create();
    const retry = await f.create({ partyId: '19', amount: 123.45 }, key.toUpperCase());
    expect(retry).toEqual(original);
    expect(f.operation).toHaveBeenCalledTimes(1);
    expect(f.financialRows).toHaveLength(1);
    expect([...f.rows.values()]).toEqual([
      expect.objectContaining({
        operation: 'APV:create',
        companyId: 11,
        actorUserId: 7,
        idempotencyKey: key,
        eventCount: 1,
        requestFingerprint: expect.any(String),
        replayResult: expect.any(Array),
        deliveredAt: expect.any(Date),
      }),
    ]);
    expect(f.client.$transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: 'ReadCommitted' }));
    expect(f.delivery.deliver).toHaveBeenCalledTimes(1);
  });

  it('serializes concurrent identical submissions before running financial work', async () => {
    const f = await fixture();
    const [first, second] = await Promise.all([f.create(), f.create()]);
    expect(second).toEqual(first);
    expect(f.operation).toHaveBeenCalledTimes(1);
    expect(f.financialRows).toHaveLength(1);
  });

  it('preserves Serializable isolation and recovers a stale-snapshot unique claim BEFORE repeating financial work', async () => {
    const f = await fixture();
    const original = await f.create();
    f.staleSnapshot();
    const replay = await f.service.create(actor as never, 'APV', payload, f.operation, { idempotencyKey: key, isolationLevel: 'Serializable' });
    expect(replay).toEqual(original);
    expect(f.operation).toHaveBeenCalledTimes(1);
    expect(f.financialRows).toHaveLength(1);
    expect(f.client.$transaction).toHaveBeenLastCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: 'Serializable' }));
  });

  it('rejects the same key with a changed payload without creating another record', async () => {
    const f = await fixture();
    await f.create();
    await expect(f.create({ ...payload, amount: 999 })).rejects.toThrow('different financial request');
    expect(f.operation).toHaveBeenCalledTimes(1);
  });

  it('retries only audit delivery when Core failed after Books committed', async () => {
    const f = await fixture();
    f.delivery.deliver.mockRejectedValueOnce(new Error('Core unavailable'));
    await expect(f.create()).rejects.toMatchObject({ response: expect.objectContaining({ committed: true, auditEventIds: expect.any(Array) }) });
    expect(f.financialRows).toHaveLength(1);
    expect([...f.rows.values()][0].deliveredAt).toBeNull();
    const response = await f.create();
    expect(response).toMatchObject({ voucher: { transactionNo: 'APV-1' } });
    expect(f.operation).toHaveBeenCalledTimes(1);
    expect(f.delivery.deliver).toHaveBeenCalledTimes(2);
  });

  it('keeps a committed receipt after acknowledgment failure and never repeats CREATE', async () => {
    const f = await fixture();
    f.client.booksAuditOutbox.update.mockRejectedValueOnce(new Error('Books acknowledgement unavailable'));
    await expect(f.create()).rejects.toMatchObject({ response: expect.objectContaining({ committed: true }) });
    await f.create();
    expect(f.operation).toHaveBeenCalledTimes(1);
    expect(f.financialRows).toHaveLength(1);
  });

  it('rolls back financial changes and the key when financial work fails', async () => {
    const f = await fixture();
    f.operation.mockImplementationOnce(async (tx) => {
      await tx.cashVoucher.create({ data: {} });
      throw new Error('posting failed');
    });
    await expect(f.create()).rejects.toThrow('posting failed');
    expect(f.rows.size).toBe(0);
    expect(f.financialRows).toHaveLength(0);
    expect(f.delivery.deliver).not.toHaveBeenCalled();
    await f.create();
    expect(f.financialRows).toHaveLength(1);
  });

  it('rejects missing/malformed domain keys before any financial transaction', async () => {
    const f = await fixture();
    await expect(f.service.create(actor as never, 'APV', payload, f.operation)).rejects.toThrow('Idempotency-Key');
    await expect(f.create(payload, 'not-a-uuid')).rejects.toThrow('Idempotency-Key');
    expect(f.client.$transaction).not.toHaveBeenCalled();
  });

  it('requires no key and writes no outbox receipt in legacy mode', async () => {
    const f = await fixture();
    process.env.PRISMA_PERSISTENCE_MODE = 'legacy';
    await expect(f.service.create(actor as never, 'APV', payload, f.operation)).resolves.toMatchObject({ message: 'Created' });
    expect(f.rows.size).toBe(0);
    expect(f.financialRows).toHaveLength(1);
    expect(f.delivery.recordWithinLegacyTransaction).toHaveBeenCalledTimes(1);
    expect(f.delivery.deliver).not.toHaveBeenCalled();
  });

  it('scopes identical UUIDs by verified company, actor, and operation', async () => {
    const f = await fixture();
    await f.create();
    for (const scope of [
      { companyId: 12, userId: 7, moduleCode: 'APV' },
      { companyId: 11, userId: 8, moduleCode: 'APV' },
      { companyId: 11, userId: 7, moduleCode: 'CV' },
    ]) {
      f.contexts.resolveForAuthorizedOperation.mockResolvedValue(await verified(scope.companyId, scope.userId, scope.moduleCode));
      await f.service.create(
        { id: scope.userId, companyId: scope.companyId } as never,
        scope.moduleCode,
        payload,
        async (tx) => {
          const record = await tx.cashVoucher.create({ data: {} } as never);
          writeCapturedTransactionAudit(tx, {
            companyId: scope.companyId,
            actorUserId: scope.userId,
            entityType: 'Voucher',
            entityId: record.id.toString(),
            action: 'CREATE',
            metadata: {},
          });
          return record;
        },
        { idempotencyKey: key },
      );
    }
    expect(f.financialRows).toHaveLength(4);
    expect(new Set([...f.rows.values()].map((row) => `${row.companyId}/${row.actorUserId}/${row.operation}/${row.idempotencyKey}`)).size).toBe(4);
  });

  it('does not consider the receipt delivered until every audit in its batch succeeds', async () => {
    const f = await fixture();
    f.operation.mockImplementationOnce(async (tx) => {
      const record = await tx.cashVoucher.create({ data: {} });
      for (const action of ['CREATE', 'SUBMIT'])
        writeCapturedTransactionAudit(tx, { companyId: 11, actorUserId: 7, entityType: 'Voucher', entityId: record.id.toString(), action, metadata: {} });
      return record;
    });
    f.delivery.deliver.mockResolvedValueOnce(1n).mockRejectedValueOnce(new Error('Core unavailable'));
    await expect(f.create()).rejects.toMatchObject({ response: expect.objectContaining({ committed: true }) });
    const receipt = [...f.rows.values()].find((row) => row.idempotencyKey);
    expect(receipt.eventCount).toBe(2);
    expect(receipt.deliveredAt).toBeInstanceOf(Date);
    expect([...f.rows.values()].filter((row) => row.deliveredAt === null)).toHaveLength(1);
    const replay = await f.create();
    expect(replay).toMatchObject({ transactionNo: 'APV-1' });
    expect(f.operation).toHaveBeenCalledTimes(1);
    expect(f.delivery.deliver).toHaveBeenCalledTimes(3);
  });

  it('replays an adopted CreditMemoService CREATE response after audit failure without repeating numbering or financial work', async () => {
    const f = await fixture();
    f.contexts.resolveForAuthorizedOperation.mockResolvedValue(await verified(11, 7, 'CM'));
    const main = new CreditMemoService(
      { persistence: f.client } as never,
      { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as never,
      {} as never,
      { validateSubmittedPayload: jest.fn() } as never,
      f.service,
    );
    // Mock accounting internals only; exercise the actual public CREATE and audit executor.
    const internals = main as any;
    jest.spyOn(internals, 'resolveBranchUnitId').mockResolvedValue(22);
    jest.spyOn(internals, 'resolveLines').mockResolvedValue([]);
    const numbering = jest.spyOn(internals, 'resolveTransactionNumberForCreate').mockResolvedValue('CM-ORIGINAL-1');
    const journal = jest.spyOn(internals, 'replaceJournalEntries').mockResolvedValue(undefined);
    jest.spyOn(internals, 'attachJournalEntries').mockImplementation(async (rows: unknown) => rows);
    jest
      .spyOn(internals, 'mapMemoWithAuditUsers')
      .mockImplementation(async (memo: any) => ({ id: memo.id.toString(), transactionNo: memo.transactionNo, status: memo.status }));
    const user = { ...actor, role: AppRole.SUPER_ADMIN, permissions: [] };
    const body = {
      branchUnitId: 22,
      currencyCode: 'PHP',
      exchangeRate: 1,
      documentDate: '2026-10-15',
      creditMemoType: 'General',
      partyCode: 'PTY-1',
      partyName: 'Party',
      lines: [],
    };
    const context = { getType: () => 'http', switchToHttp: () => ({ getRequest: () => ({ headers: { 'idempotency-key': key } }) }) };
    const submit = () =>
      firstValueFrom(new FinancialRequestContextInterceptor().intercept(context as never, { handle: () => from(main.create(user as never, body)) }));
    f.delivery.deliver.mockRejectedValueOnce(new Error('Core unavailable'));
    await expect(submit()).rejects.toMatchObject({ response: expect.objectContaining({ committed: true }) });
    expect(f.financialRows).toHaveLength(1);
    const retry = await submit();
    expect(retry).toMatchObject({ message: 'Credit memo created successfully.', memo: { id: '1', transactionNo: 'CM-ORIGINAL-1', status: 'FOR_APPROVAL' } });
    expect(numbering).toHaveBeenCalledTimes(1);
    expect(journal).toHaveBeenCalledTimes(1);
    expect(f.financialRows).toHaveLength(1);
    expect([...f.rows.values()][0]).toMatchObject({
      entityType: 'CreditMemo',
      moduleCode: 'CM',
      entityId: '1',
      action: 'CREATE',
      deliveredAt: expect.any(Date),
    });
  });

  it('authorizes replay against the original stored branch, not a newly resolved default', async () => {
    const f = await fixture();
    const original = await f.service.create(actor as never, 'APV', payload, f.operation, { idempotencyKey: key, companyUnitId: 22 });
    f.contexts.resolveForAuthorizedOperation.mockResolvedValue(await verified(11, 7, 'APV', [22, 23]));
    await expect(f.service.create(actor as never, 'APV', payload, f.operation, { idempotencyKey: key, companyUnitId: 23 })).resolves.toEqual(original);
    f.contexts.resolveForAuthorizedOperation.mockResolvedValue(await verified(11, 7, 'APV', [23]));
    await expect(f.service.create(actor as never, 'APV', payload, f.operation, { idempotencyKey: key, companyUnitId: 23 })).rejects.toThrow(
      'Original financial branch',
    );
    expect(f.operation).toHaveBeenCalledTimes(1);
    expect(f.financialRows).toHaveLength(1);
  });

  it('rejects a new CREATE outside the authorized branch scope before claiming or writing', async () => {
    const f = await fixture();
    await expect(f.service.create(actor as never, 'APV', payload, f.operation, { idempotencyKey: key, companyUnitId: 23 })).rejects.toThrow('Financial branch');
    expect(f.rows.size).toBe(0);
    expect(f.operation).not.toHaveBeenCalled();
  });

  it('fails closed if a persisted receipt or its audit batch is incomplete', async () => {
    const f = await fixture();
    await f.create();
    const receipt = [...f.rows.values()][0];
    receipt.eventCount = 2;
    await expect(f.create()).rejects.toThrow('batch is incomplete');
    receipt.eventCount = 1;
    receipt.replayResult = null;
    await expect(f.create()).rejects.toThrow('Incomplete financial replay');
    expect(f.operation).toHaveBeenCalledTimes(1);
  });
});

describe('financial replay values', () => {
  it('round-trips exact decimals, BigInts, dates, arrays, null and undefined without metadata-key collisions', () => {
    const value = {
      id: 9007199254740999n,
      amount: new Prisma.Decimal('999999999999.123456'),
      createdAt: new Date('2026-10-15T00:00:00Z'),
      nothing: undefined,
      nested: [null, { $type: 'bigint', value: 'not a tag' }],
    };
    expect(decodeFinancialReplay(encodeFinancialReplay(value) as Prisma.JsonValue)).toEqual(value);
    expect(financialRequestFingerprint({ a: 1, b: 2 })).toBe(financialRequestFingerprint({ b: 2, a: 1 }));
  });
});
