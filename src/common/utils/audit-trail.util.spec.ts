import { PrismaService } from '../../prisma/prisma.service';
import { getAuditTrail, writeAuditEvent } from './audit-trail.util';

describe('reusable audit helpers', () => {
  it('writes through the supplied client so callers can use a transaction', async () => {
    const create = jest.fn().mockResolvedValue({});
    const client = { auditLog: { create } } as unknown as PrismaService;

    await writeAuditEvent(client, {
      actorUserId: 7,
      companyId: 12,
      entityType: 'PurchaseRequest',
      entityId: 9007199254740993n,
      action: 'UPDATE',
      module: 'Purchase Request',
      referenceNo: 'PR-001',
      description: 'Updated request.',
      details: { status: 'DRAFT' },
    });

    expect(create).toHaveBeenCalledWith({
      data: {
        actorUserId: 7,
        companyId: 12,
        entityType: 'PurchaseRequest',
        entityId: '9007199254740993',
        action: 'UPDATE',
        metadata: { description: 'Updated request.', module: 'Purchase Request', referenceNo: 'PR-001', status: 'DRAFT' },
      },
    });
  });

  it('returns a counted audit page with stable newest-first ordering', async () => {
    const createdAt = new Date('2026-10-05T01:00:00.000Z');
    const findMany = jest.fn().mockResolvedValue([
      { id: 11n, action: 'UPDATE', metadata: { description: 'Updated request.' }, actorUser: { name: 'Jane' }, createdAt },
      { id: 10n, action: 'CREATE', metadata: null, actorUser: null, createdAt },
    ]);
    const count = jest.fn().mockResolvedValue(8);
    const prisma = { auditLog: { findMany, count } } as unknown as PrismaService;

    await expect(getAuditTrail(prisma, { companyId: 12, entityType: 'PurchaseRequest', entityId: 42n, take: 6 })).resolves.toEqual({
      events: [
        { id: '11', action: 'UPDATE', actorName: 'Jane', description: 'Updated request.', createdAt: createdAt.toISOString() },
        { id: '10', action: 'CREATE', actorName: 'Unknown user', description: 'CREATE', createdAt: createdAt.toISOString() },
      ],
      total: 8,
    });
    const where = { companyId: 12, entityType: 'PurchaseRequest', entityId: '42' };
    expect(findMany).toHaveBeenCalledWith({
      where,
      include: { actorUser: { select: { name: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 6,
    });
    expect(count).toHaveBeenCalledWith({ where });
  });
});
