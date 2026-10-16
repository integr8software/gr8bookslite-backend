import { BooksContextService, type CoreVerifiedBooksContext } from '../../core/access/books-context.service';
import { PermissionAction } from '../../common/enums/permission-action.enum';
import { EntitlementService } from '../../common/access/entitlements/entitlement.service';
import { PermissionService } from '../../common/access/permissions/permission.service';
import { BooksAuditDeliveryService } from '../../core/workspace/audit-logs/books-audit-delivery.service';
import { BooksAuditTransactionService } from './books-audit-transaction.service';

let context: CoreVerifiedBooksContext;
const id = 'f51b2d41-5dd4-471b-9ff9-47b853c07c94';
const event = { entityType: 'Voucher', entityId: 19n, action: 'POST', metadata: { description: 'Posted' } };

describe('Books durable financial audit boundary', () => {
  beforeEach(async () => {
    const resolver = { resolve: jest.fn().mockResolvedValue({ user: { id: 7, systemRole: 'SUPER_ADMIN' }, membership: null }) };
    const core = { persistence: { company: { findUnique: jest.fn().mockResolvedValue({ id: 11, units: [{ id: 22 }] }) } } };
    const service = new BooksContextService(resolver as never, new EntitlementService(), new PermissionService(), core as never);
    context = await service.resolve({ sub: 7, companyId: 11 } as never, { moduleCode: 'APV', permissionCode: 'APV', action: PermissionAction.CREATE });
  });

  function fixture() {
    const stored = {
      id,
      companyId: 11,
      actorUserId: 7,
      moduleCode: 'APV',
      entityType: 'Voucher',
      entityId: '19',
      action: 'POST',
      metadata: { description: 'Posted', module: 'APV' },
      createdAt: new Date(),
      deliveredAt: null,
    };
    const outbox = { create: jest.fn().mockResolvedValue({ id }), findMany: jest.fn().mockResolvedValue([stored]), update: jest.fn().mockResolvedValue({}) };
    const tx = { booksAuditOutbox: outbox };
    const prisma = { client: { $transaction: jest.fn().mockImplementation((operation) => operation(tx)), booksAuditOutbox: outbox } };
    const delivery = { deliver: jest.fn().mockResolvedValue(15n) };
    return { service: new BooksAuditTransactionService(prisma as never, delivery as never), prisma, delivery, outbox, tx, stored };
  }

  it('persists the audit in the financial transaction and awaits Core delivery before returning', async () => {
    const { service, tx, outbox, delivery } = fixture();
    const result = await service.execute(context, async (client, audit) => {
      expect(client).toBe(tx);
      audit(event);
      return 'posted';
    });
    expect(result).toBe('posted');
    expect(outbox.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ companyId: 11, actorUserId: 7, entityId: '19', metadata: { description: 'Posted', module: 'APV' } }),
      select: { id: true },
    });
    expect(delivery.deliver).toHaveBeenCalledTimes(1);
    expect(outbox.update).toHaveBeenCalledWith({ where: { id, companyId: 11 }, data: { deliveredAt: expect.any(Date) } });
  });

  it('rolls back the transaction contract on financial failure without delivering audit', async () => {
    const { service, delivery, outbox } = fixture();
    await expect(
      service.execute(context, async () => {
        throw new Error('financial failure');
      }),
    ).rejects.toThrow('financial failure');
    expect(delivery.deliver).not.toHaveBeenCalled();
    expect(outbox.create).not.toHaveBeenCalled();
  });

  it('refuses an unaudited financial transaction', async () => {
    const { service, delivery } = fixture();
    await expect(service.execute(context, async () => 'posted')).rejects.toThrow('at least one');
    expect(delivery.deliver).not.toHaveBeenCalled();
  });

  it('does not report success when Core delivery fails after Books commit', async () => {
    const { service, delivery, outbox } = fixture();
    delivery.deliver.mockRejectedValue(new Error('Core unavailable'));
    await expect(
      service.execute(context, async (_tx, audit) => {
        audit(event);
        return 'posted';
      }),
    ).rejects.toMatchObject({ response: expect.objectContaining({ auditEventIds: [id], message: expect.stringContaining('transaction committed') }) });
    expect(outbox.update).not.toHaveBeenCalled();
  });

  it('retries stored audit without replaying financial work', async () => {
    const { service, prisma, delivery } = fixture();
    await service.retryDelivery(context, [id, id]);
    expect(prisma.client.$transaction).not.toHaveBeenCalled();
    expect(delivery.deliver).toHaveBeenCalledTimes(1);
    expect(prisma.client.booksAuditOutbox.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { companyId: 11, id: { in: [id] }, moduleCode: 'APV' } }),
    );
  });

  it('rejects missing/foreign audit IDs and skips acknowledged records', async () => {
    const { service, outbox, delivery, stored } = fixture();
    outbox.findMany.mockResolvedValueOnce([]);
    await expect(service.retryDelivery(context, [id])).rejects.toThrow('authorized company/module');
    outbox.findMany.mockResolvedValueOnce([{ ...stored, deliveredAt: new Date() }]);
    await service.retryDelivery(context, [id]);
    expect(delivery.deliver).not.toHaveBeenCalled();
  });

  it('leaves the event recoverable if Books acknowledgement fails after Core delivery', async () => {
    const { service, outbox, delivery } = fixture();
    outbox.update.mockRejectedValue(new Error('acknowledgement failed'));
    await expect(
      service.execute(context, async (_tx, audit) => {
        audit(event);
        return 'posted';
      }),
    ).rejects.toThrow('Books transaction committed');
    expect(delivery.deliver).toHaveBeenCalledTimes(1);
  });
  it('rejects serialized context lookalikes before any database call', async () => {
    const { service, prisma } = fixture();
    const unverified = JSON.parse(JSON.stringify(context)) as CoreVerifiedBooksContext;
    await expect(service.retryDelivery(unverified, [id])).rejects.toThrow('Core-verified');
    expect(prisma.client.booksAuditOutbox.findMany).not.toHaveBeenCalled();
  });
  it('does not deliver when writing the outbox or committing Books fails', async () => {
    const { service, prisma, outbox, delivery } = fixture();
    outbox.create.mockRejectedValueOnce(new Error('outbox insert failed'));
    await expect(service.execute(context, async (_tx, audit) => audit(event))).rejects.toThrow('outbox insert failed');
    prisma.client.$transaction.mockRejectedValueOnce(new Error('commit failed'));
    await expect(service.execute(context, async (_tx, audit) => audit(event))).rejects.toThrow('commit failed');
    expect(delivery.deliver).not.toHaveBeenCalled();
  });

  it('reconciles a Core commit followed by a Books acknowledgement failure without duplicate AuditLog rows', async () => {
    const { prisma, outbox } = fixture();
    let record: any = null;
    const coreTx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      auditLog: {
        findFirst: jest.fn().mockImplementation(() => record),
        create: jest.fn().mockImplementation(({ data }) => (record = { ...data, id: 15n })),
      },
    };
    const delivery = new BooksAuditDeliveryService({ client: { $transaction: jest.fn().mockImplementation((operation) => operation(coreTx)) } } as never);
    const service = new BooksAuditTransactionService(prisma as never, delivery);
    outbox.update.mockRejectedValueOnce(new Error('ack unavailable'));
    await expect(service.execute(context, async (_tx, audit) => audit(event))).rejects.toThrow('transaction committed');
    await service.retryDelivery(context, [id]);
    expect(coreTx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(outbox.update).toHaveBeenCalledTimes(2);
    expect(record).toMatchObject({ companyId: 11, actorUserId: 7, entityId: '19' });
  });
  it('preserves supplied event timestamps and the existing human-readable module metadata', async () => {
    const { service, outbox } = fixture();
    const createdAt = new Date('2026-10-14T01:02:03.456Z');
    await service.execute(context, async (_tx, audit) =>
      audit({ ...event, createdAt, metadata: { module: 'Accounts Payable Voucher', description: 'Posted' } }),
    );
    expect(outbox.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ createdAt, metadata: { module: 'Accounts Payable Voucher', description: 'Posted' } }),
      select: { id: true },
    });
  });
  it('preserves the financial isolation level and timeout', async () => {
    const { service, prisma } = fixture();
    await service.execute(
      context,
      async (_tx, audit) => {
        audit(event);
        return 'posted';
      },
      { isolationLevel: 'Serializable', timeout: 30000 },
    );
    expect(prisma.client.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable', timeout: 30000 });
  });

  it('retries pending entity audit before allowing a repeated status request to succeed', async () => {
    const savedEnvironment = { ...process.env };
    try {
      process.env.PRISMA_PERSISTENCE_MODE = 'domains';
      process.env.POSTGRES_URL = 'postgresql://test:test@localhost:5432';
      const { prisma, delivery, outbox } = fixture();
      const contexts = { resolveForAuthorizedOperation: jest.fn().mockResolvedValue(context) };
      const service = new BooksAuditTransactionService(prisma as never, delivery as never, contexts as never);
      delivery.deliver.mockRejectedValueOnce(new Error('Core unavailable'));
      await expect(service.retryEntityAudits({} as never, 'APV', 'Voucher', 19n)).rejects.toMatchObject({
        response: expect.objectContaining({ committed: true }),
      });
      expect(outbox.update).not.toHaveBeenCalled();
      await service.retryEntityAudits({} as never, 'APV', 'Voucher', 19n);
      expect(prisma.client.$transaction).not.toHaveBeenCalled();
      expect(outbox.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { companyId: 11, moduleCode: 'APV', entityType: 'Voucher', entityId: '19', deliveredAt: null } }),
      );
      expect(outbox.update).toHaveBeenCalledTimes(1);
    } finally {
      process.env = savedEnvironment;
    }
  });
});
