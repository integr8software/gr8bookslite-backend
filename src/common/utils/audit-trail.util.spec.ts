import { captureTransactionAudit } from '../audit/transaction-audit-context';
import type { AuthUser } from '../interfaces/auth-user.interface';
import { getApprovalHistory, getAuditTrail, writeAuditEvent, writeModuleAuditEvent } from './audit-trail.util';

describe('reusable audit helpers', () => {
  const mockUser = { id: 7 } as unknown as AuthUser;

  describe('writeAuditEvent', () => {
    it('writes through the supplied client with actorUserId', async () => {
      const create = jest.fn().mockResolvedValue({});
      const client = { auditLog: { create } } as any;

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

    it('extracts actorUserId from user object when actorUserId is omitted', async () => {
      const create = jest.fn().mockResolvedValue({});
      const client = { auditLog: { create } } as any;

      await writeAuditEvent(client, {
        user: mockUser,
        companyId: 12,
        entityType: 'AdvancesToSupplier',
        entityId: 101n,
        action: 'CREATE',
        module: 'Advances to Supplier',
        referenceNo: 'ATS-001',
        description: 'Created advance to supplier.',
      });

      expect(create).toHaveBeenCalledWith({
        data: {
          actorUserId: 7,
          companyId: 12,
          entityType: 'AdvancesToSupplier',
          entityId: '101',
          action: 'CREATE',
          metadata: { description: 'Created advance to supplier.', module: 'Advances to Supplier', referenceNo: 'ATS-001' },
        },
      });
    });

    it('throws an error if neither actorUserId nor user is provided', async () => {
      const create = jest.fn().mockResolvedValue({});
      const client = { auditLog: { create } } as any;

      await expect(
        writeAuditEvent(client, {
          companyId: 12,
          entityType: 'PurchaseRequest',
          entityId: 101n,
          action: 'CREATE',
          module: 'Purchase Request',
          referenceNo: 'PR-001',
          description: 'Created request.',
        }),
      ).rejects.toThrow('Audit log requires actorUserId or user with an id.');
    });

    it('captures a Books transaction audit event for the owning audited transaction', async () => {
      const tx = {};
      const capture = jest.fn();

      await captureTransactionAudit(tx, capture, async () => {
        await writeAuditEvent(tx as never, {
          user: mockUser,
          companyId: 12,
          entityType: 'PurchaseRequest',
          entityId: 101n,
          action: 'CREATE',
          module: 'Purchase Request',
          referenceNo: 'PR-001',
          description: 'Created request.',
          details: { status: 'DRAFT', ignored: undefined },
        });
      });

      expect(capture).toHaveBeenCalledWith({
        actorUserId: 7,
        companyId: 12,
        entityType: 'PurchaseRequest',
        entityId: '101',
        action: 'CREATE',
        metadata: { description: 'Created request.', module: 'Purchase Request', referenceNo: 'PR-001', status: 'DRAFT' },
      });
    });

    it('rejects Books audit writes outside an audited transaction', async () => {
      await expect(
        writeAuditEvent({} as never, {
          user: mockUser,
          companyId: 12,
          entityType: 'PurchaseRequest',
          entityId: 101n,
          action: 'CREATE',
          module: 'Purchase Request',
          referenceNo: 'PR-001',
          description: 'Created request.',
        }),
      ).rejects.toThrow('Financial audit requires the audited Books transaction executor.');
    });
  });

  describe('writeModuleAuditEvent', () => {
    it('uses defaultClient when client is not passed in ServiceAuditInput', async () => {
      const create = jest.fn().mockResolvedValue({});
      const defaultClient = { auditLog: { create } } as any;

      await writeModuleAuditEvent(
        defaultClient,
        { module: 'Disbursement Voucher', entityType: 'DisbursementVoucher' },
        {
          user: mockUser,
          companyId: 10,
          recordId: 55n,
          transNo: 'DV-2026-001',
          action: 'STATUS_CHANGE',
          description: 'DV status changed.',
          details: { fromStatus: 'Draft', status: 'For Approval' },
        },
      );

      expect(create).toHaveBeenCalledWith({
        data: {
          actorUserId: 7,
          companyId: 10,
          entityType: 'DisbursementVoucher',
          entityId: '55',
          action: 'STATUS_CHANGE',
          metadata: {
            description: 'DV status changed.',
            module: 'Disbursement Voucher',
            referenceNo: 'DV-2026-001',
            fromStatus: 'Draft',
            status: 'For Approval',
          },
        },
      });
    });

    it('uses transaction client when client is passed in ServiceAuditInput', async () => {
      const defaultCreate = jest.fn();
      const txCreate = jest.fn().mockResolvedValue({});
      const defaultClient = { auditLog: { create: defaultCreate } } as any;
      const txClient = { auditLog: { create: txCreate } } as any;

      await writeModuleAuditEvent(
        defaultClient,
        { module: 'Cash Advance', entityType: 'CashAdvance' },
        {
          user: mockUser,
          companyId: 10,
          recordId: '77',
          transNo: 'CA-2026-001',
          action: 'CREATE',
          description: 'Cash advance created.',
          client: txClient,
        },
      );

      expect(defaultCreate).not.toHaveBeenCalled();
      expect(txCreate).toHaveBeenCalledWith({
        data: {
          actorUserId: 7,
          companyId: 10,
          entityType: 'CashAdvance',
          entityId: '77',
          action: 'CREATE',
          metadata: {
            description: 'Cash advance created.',
            module: 'Cash Advance',
            referenceNo: 'CA-2026-001',
          },
        },
      });
    });
  });

  describe('getAuditTrail', () => {
    it('returns a counted audit page with stable newest-first ordering', async () => {
      const createdAt = new Date('2026-10-05T01:00:00.000Z');
      const findMany = jest.fn().mockResolvedValue([
        { id: 11n, action: 'UPDATE', metadata: { description: 'Updated request.' }, actorUser: { name: 'Jane' }, createdAt },
        { id: 10n, action: 'CREATE', metadata: null, actorUser: null, createdAt },
      ]);
      const count = jest.fn().mockResolvedValue(8);
      const prisma = { auditLog: { findMany, count } } as any;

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

  describe('getApprovalHistory', () => {
    it('returns formatted approval history when an approval transaction exists', async () => {
      const createdAt = new Date('2026-10-01T10:00:00.000Z');
      const submittedAt = new Date('2026-10-02T10:00:00.000Z');
      const approvedAt = new Date('2026-10-03T10:00:00.000Z');

      const findFirst = jest.fn().mockResolvedValue({
        createdAt: submittedAt,
        approvers: [
          {
            user: { name: 'Manager' },
            sequence: 1,
            status: 'Approved',
            approvedAt,
            remarks: 'Looks good',
          },
        ],
      });
      const prisma = { approvalTransaction: { findFirst } } as any;

      const result = await getApprovalHistory(prisma, {
        companyId: 10,
        moduleScope: 'DV',
        referenceNo: 'DV-001',
        record: {
          createdAt,
          status: 'For Approval',
        },
      });

      expect(result).toEqual({
        history: {
          createdAt: createdAt.toISOString(),
          submittedAt: submittedAt.toISOString(),
          status: 'For Approval',
          postedAt: null,
          disapprovedAt: null,
          approvers: [
            {
              name: 'Manager',
              sequence: 1,
              status: 'Approved',
              approvedAt: approvedAt.toISOString(),
              remarks: 'Looks good',
            },
          ],
        },
      });
    });

    it('falls back to null submittedAt when transaction is in draft and no approval record exists', async () => {
      const createdAt = new Date('2026-10-01T10:00:00.000Z');
      const findFirst = jest.fn().mockResolvedValue(null);
      const prisma = { approvalTransaction: { findFirst } } as any;

      const result = await getApprovalHistory(prisma, {
        companyId: 10,
        moduleScope: 'DV',
        referenceNo: 'DV-001',
        record: {
          createdAt,
          status: 'DRAFT',
        },
      });

      expect(result.history.submittedAt).toBeNull();
      expect(result.history.approvers).toEqual([]);
    });
  });
});
