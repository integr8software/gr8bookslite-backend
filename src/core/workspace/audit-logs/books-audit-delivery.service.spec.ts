import { BooksAuditDeliveryService, BooksAuditDeliveryMetadataKey } from './books-audit-delivery.service';

import { mapWorkspaceAuditLog } from './mappers/workspace-audit-log.mapper';

const event = {
  id: 'f51b2d41-5dd4-471b-9ff9-47b853c07c94',
  companyId: 11,
  actorUserId: 7,
  entityType: 'Voucher',
  entityId: '19',
  action: 'POST',
  metadata: { module: 'APV', description: 'Posted' },
  createdAt: new Date('2026-10-14T00:00:00Z'),
};

describe('Core Books audit delivery', () => {
  function fixture() {
    let stored: any = null;
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      auditLog: {
        findFirst: jest.fn().mockImplementation(() => stored),
        create: jest.fn().mockImplementation(({ data }) => {
          stored = { ...data, id: 15n };
          return stored;
        }),
      },
    };
    const $transaction = jest.fn().mockImplementation((operation) => operation(tx));
    return { service: new BooksAuditDeliveryService({ client: { $transaction } } as never), tx, $transaction };
  }

  it('serializes delivery under a transaction advisory lock and writes the original event time', async () => {
    const { service, tx, $transaction } = fixture();
    await expect(service.deliver(event)).resolves.toBe(15n);
    expect($transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'ReadCommitted' });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(typeof tx.$queryRaw.mock.calls[0][1]).toBe('bigint');
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          companyId: 11,
          actorUserId: 7,
          createdAt: event.createdAt,
          metadata: expect.objectContaining({ module: 'APV', [BooksAuditDeliveryMetadataKey]: expect.objectContaining({ id: event.id }) }),
        }),
      }),
    );
  });

  it('does not duplicate an acknowledged Core event when Books acknowledgement is retried', async () => {
    const { service, tx } = fixture();
    await service.deliver(event);
    await expect(service.deliver({ ...event, metadata: { description: 'Posted', module: 'APV' } })).resolves.toBe(15n);
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('rejects reuse of a delivery identity with altered content', async () => {
    const { service } = fixture();
    await service.deliver(event);
    await expect(service.deliver({ ...event, entityId: 'other' })).rejects.toThrow('reused');
  });

  it('rejects malformed identities and reserved metadata before opening a transaction', async () => {
    const { service, $transaction } = fixture();
    await expect(service.deliver({ ...event, companyId: 0 })).rejects.toThrow('Invalid');
    await expect(service.deliver({ ...event, id: 'bad' })).rejects.toThrow('Invalid');
    await expect(service.deliver({ ...event, metadata: { [BooksAuditDeliveryMetadataKey]: {} } })).rejects.toThrow('Invalid');
    expect($transaction).not.toHaveBeenCalled();
  });

  it('propagates Core commit failures for durable Books reconciliation', async () => {
    const { service, $transaction } = fixture();
    $transaction.mockRejectedValue(new Error('Core unavailable'));
    await expect(service.deliver(event)).rejects.toThrow('Core unavailable');
  });
  it('normalizes UUID casing and ignores transport-only fields in the payload digest', async () => {
    const { service, tx } = fixture();
    await service.deliver({ ...event, id: event.id.toUpperCase() });
    await service.deliver({ ...event, deliveredAt: null } as typeof event);
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });
  it('preserves the existing public audit response when delivery metadata is added', async () => {
    const { service, tx } = fixture();
    await service.deliver(event);
    const data = tx.auditLog.create.mock.calls[0][0].data;
    const original = { ...event, id: 15n, company: { name: 'Company' }, actorUser: { name: 'Actor', systemRole: 'USER' }, ipAddress: null };
    const before = mapWorkspaceAuditLog(original as never);
    const after = mapWorkspaceAuditLog({ ...original, ...data } as never);
    expect(after).toEqual(before);
    expect(after).not.toHaveProperty('metadata');
  });
});

describe('legacy single-database financial audit compatibility', () => {
  const savedEnvironment = { ...process.env };
  beforeEach(() => {
    process.env.PRISMA_PERSISTENCE_MODE = 'legacy';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/legacy_fixture';
  });
  afterEach(() => {
    process.env = { ...savedEnvironment };
  });

  it('binds event values on the supplied transaction without opening a Core transaction', async () => {
    const core = { client: { $transaction: jest.fn() } };
    const service = new BooksAuditDeliveryService(core as never);
    const tx = { $executeRaw: jest.fn().mockResolvedValue(1) };
    const metadata = { description: "O'Brien; DROP TABLE audit_logs;", module: 'APV' };
    await service.recordWithinLegacyTransaction(tx, { ...event, metadata });
    const query = tx.$executeRaw.mock.calls[0][0] as { text: string; values: unknown[] };
    expect(query.text).toContain('INSERT INTO audit_logs');
    expect(query.text).not.toContain(metadata.description);
    expect(query.values).toContain(JSON.stringify(metadata));
    expect(query.values).toContain(event.createdAt);
    expect(core.client.$transaction).not.toHaveBeenCalled();
  });

  it('propagates audit insert failure to the caller Books transaction', async () => {
    const service = new BooksAuditDeliveryService({} as never);
    const tx = { $executeRaw: jest.fn().mockRejectedValue(new Error('audit insert failed')) };
    await expect(service.recordWithinLegacyTransaction(tx, event)).rejects.toThrow('audit insert failed');
  });

  it('refuses legacy SQL in independent mode before querying either database', async () => {
    process.env.PRISMA_PERSISTENCE_MODE = 'domains';
    process.env.POSTGRES_URL = 'postgresql://test:test@localhost:5432';
    const service = new BooksAuditDeliveryService({} as never);
    const tx = { $executeRaw: jest.fn() };
    await expect(service.recordWithinLegacyTransaction(tx, event)).rejects.toThrow('forbidden');
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});
