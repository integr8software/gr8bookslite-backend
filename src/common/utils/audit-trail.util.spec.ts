import { PrismaService } from '../../prisma/prisma.service';
import { findAuditTrailEvents } from './audit-trail.util';

describe('findAuditTrailEvents', () => {
  const companyId = 12;
  const recordId = 9007199254740993n;
  const entityTypes = ['CashVoucher', 'Transaction:CV'];
  const transactionNo = 'CV-000123';

  it('queries the company and record audit logs in a stable chronological order', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = { auditLog: { findMany } } as unknown as PrismaService;

    await expect(findAuditTrailEvents(prisma, companyId, recordId, entityTypes, transactionNo)).resolves.toEqual([]);

    expect(findMany).toHaveBeenCalledWith({
      where: { companyId, entityType: { in: entityTypes }, entityId: '9007199254740993' },
      include: { actorUser: { select: { name: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  });

  it('uses metadata overrides and preserves the returned event order', async () => {
    const firstCreatedAt = new Date('2026-10-05T01:00:00.000Z');
    const secondCreatedAt = new Date('2026-10-05T02:00:00.000Z');
    const findMany = jest.fn().mockResolvedValue([
      {
        action: 'CREATE',
        metadata: { label: 'Submitted', referenceNo: 42, remarks: { reason: 'Ready' }, description: 'Ignored' },
        actorUser: { name: 'Jane Doe' },
        createdAt: firstCreatedAt,
      },
      {
        action: 'APPROVED',
        metadata: { description: 'Approved for payment' },
        actorUser: { name: 'John Doe' },
        createdAt: secondCreatedAt,
      },
    ]);
    const prisma = { auditLog: { findMany } } as unknown as PrismaService;

    await expect(findAuditTrailEvents(prisma, companyId, recordId, entityTypes, transactionNo)).resolves.toEqual([
      {
        action: 'CREATE',
        label: 'Submitted',
        referenceNo: '42',
        actor: 'Jane Doe',
        createdAt: firstCreatedAt,
        remarks: '{"reason":"Ready"}',
      },
      {
        action: 'APPROVED',
        label: 'APPROVED',
        referenceNo: transactionNo,
        actor: 'John Doe',
        createdAt: secondCreatedAt,
        remarks: 'Approved for payment',
      },
    ]);
  });

  it('falls back to action labels, the transaction number, and System for missing metadata and actors', async () => {
    const createdAt = new Date('2026-10-05T03:00:00.000Z');
    const findMany = jest.fn().mockResolvedValue([
      { action: 'CREATE', metadata: null, actorUser: null, createdAt },
      { action: 'UPDATE', metadata: 'legacy metadata', actorUser: { name: '' }, createdAt },
      { action: 'DELETE', metadata: {}, actorUser: null, createdAt },
    ]);
    const prisma = { auditLog: { findMany } } as unknown as PrismaService;

    const events = await findAuditTrailEvents(prisma, companyId, recordId, entityTypes, transactionNo);

    expect(events).toEqual([
      { action: 'CREATE', label: 'Created', referenceNo: transactionNo, actor: 'System', createdAt, remarks: '' },
      { action: 'UPDATE', label: 'Updated', referenceNo: transactionNo, actor: 'System', createdAt, remarks: '' },
      { action: 'DELETE', label: 'Deleted', referenceNo: transactionNo, actor: 'System', createdAt, remarks: '' },
    ]);
  });
});
