import { describe, expect, it } from '@jest/globals';
import type { WorkspaceAuditLogRecord } from '../prisma/workspace-audit-log.include';
import { mapWorkspaceAuditLog } from './workspace-audit-log.mapper';

describe('mapWorkspaceAuditLog', () => {
  it('maps cancel events to a readable past-tense description', () => {
    const log = {
      id: 7n,
      companyId: 10,
      company: { name: 'Example Company' },
      actorUserId: 12,
      actorUser: { name: 'Alex User', email: 'alex@example.com', systemRole: 'ADMIN' },
      action: 'CANCEL',
      entityType: 'PurchaseOrder',
      entityId: '42',
      metadata: { module: 'Purchase Order' },
      ipAddress: null,
      createdAt: new Date('2026-09-29T00:00:00.000Z'),
    } as unknown as WorkspaceAuditLogRecord;

    const result = mapWorkspaceAuditLog(log);

    expect(result.action).toBe('Cancel');
    expect(result.description).toBe('Purchase Order record 42 was cancelled.');
  });

  it('preserves an explicit cancellation description', () => {
    const log = {
      id: 8n,
      companyId: 10,
      company: null,
      actorUserId: 12,
      actorUser: null,
      action: 'CANCEL',
      entityType: 'PurchaseOrder',
      entityId: '42',
      metadata: { module: 'Purchase Order', description: 'Purchase Order PO-000042 was cancelled by the requester.' },
      ipAddress: null,
      createdAt: new Date('2026-09-29T00:00:00.000Z'),
    } as unknown as WorkspaceAuditLogRecord;

    expect(mapWorkspaceAuditLog(log).description).toBe('Purchase Order PO-000042 was cancelled by the requester.');
  });
});
