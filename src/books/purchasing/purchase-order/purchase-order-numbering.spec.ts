import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ConflictException } from '@nestjs/common';
import { Prisma, PurchaseOrderStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import * as numbering from '../../../books/system-administration/transaction-number-sequences/services/transaction-number-sequence-generator.service';
import type { CreatePurchaseOrderDto } from './dto/create-purchase-order.dto';
import { PurchaseOrderService } from './purchase-order.service';

type ServiceInternals = {
  resolveBranch: PurchaseOrderService['resolveBranch'];
  resolveReferences: PurchaseOrderService['resolveReferences'];
  entries: PurchaseOrderService['entries'];
  header: PurchaseOrderService['header'];
  map: PurchaseOrderService['map'];
  ensureTransNo: PurchaseOrderService['ensureTransNo'];
  resolveApprovalAwareSubmissionStatus: PurchaseOrderService['resolveApprovalAwareSubmissionStatus'];
};

describe('Purchase order number allocation', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function setup() {
    const saved = { id: 1n, transNo: 'PO-000004', status: PurchaseOrderStatus.POSTED };
    const findFirst = jest.fn<(args?: unknown) => Promise<{ id: bigint } | null>>().mockResolvedValue({ id: 3n });
    const create = jest.fn<() => Promise<typeof saved>>().mockResolvedValue(saved);
    const auditLogCreate = jest.fn<(args: unknown) => Promise<unknown>>().mockResolvedValue({});
    const tx = { purchaseOrder: { findFirst, create } };
    const transaction = jest
      .fn<(callback: (client: typeof tx) => Promise<unknown>, options?: unknown) => Promise<unknown>>()
      .mockImplementation((callback) => callback(tx));
    const prismaProvider = { persistence: { $transaction: transaction, purchaseOrder: { findFirst } } } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn<any>().mockResolvedValue(undefined),
      createAuditLog: auditLogCreate,
      findFirstCompanyUnit: jest.fn<any>().mockResolvedValue({ id: 2, name: 'Main Branch' }),
      numberingReferences: jest.fn<any>().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const service = new PurchaseOrderService(prismaProvider, core);
    const internals = service as unknown as ServiceInternals;
    jest.spyOn(internals, 'resolveApprovalAwareSubmissionStatus').mockResolvedValue(PurchaseOrderStatus.POSTED as never);
    jest.spyOn(internals, 'resolveBranch').mockResolvedValue(2);
    jest
      .spyOn(internals, 'resolveReferences')
      .mockResolvedValue({ purchaseType: ['Goods'], party: { id: 1n } } as Awaited<ReturnType<ServiceInternals['resolveReferences']>>);
    jest.spyOn(internals, 'entries').mockResolvedValue([]);
    const header = jest.spyOn(internals, 'header').mockReturnValue({} as ReturnType<ServiceInternals['header']>);
    jest.spyOn(internals, 'map').mockReturnValue({ id: '1', transNo: saved.transNo } as ReturnType<ServiceInternals['map']>);
    const user = { id: 1, companyId: 1, role: AppRole.SUPER_ADMIN } as AuthUser;
    const dto = { transNo: 'PO-2026-20260002', branchUnitId: 2, items: [] } as unknown as CreatePurchaseOrderDto;
    return { service, internals, user, dto, transaction, create, findFirst, header, auditLogCreate };
  }

  it('allocates a fresh number instead of saving the stale Copy From form number', async () => {
    const { service, user, dto, header, transaction, findFirst, auditLogCreate } = setup();
    const resolve = jest.spyOn(numbering, 'resolveTransactionNumberForCompanyBranch').mockImplementation(async (_tx, options) => {
      expect(await options.isIssued?.('PO-000003', { companyId: 1, branchUnitId: 2, moduleCode: 'PO', scope: 'branch' })).toBe(true);
      return 'PO-000004';
    });
    const result = await service.create(user, dto);
    expect(result.purchaseOrder.transNo).toBe('PO-000004');
    expect(header).toHaveBeenCalledWith(1, 2, expect.objectContaining({ transNo: 'PO-000004' }), expect.anything(), 1, PurchaseOrderStatus.POSTED, null);
    expect(resolve).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ moduleCode: 'PO', requestedTransactionNumber: dto.transNo }),
      expect.anything(),
    );
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    expect(findFirst).toHaveBeenCalledWith({ where: { companyId: 1, branchUnitId: 2, transNo: 'PO-000003' }, select: { id: true } });
    expect(auditLogCreate).toHaveBeenCalledWith({
      data: {
        actorUserId: user.id,
        companyId: user.companyId,
        action: 'CREATE',
        entityType: 'PurchaseOrder',
        entityId: '1',
        metadata: {
          description: 'Purchase Order PO-000004 was created.',
          module: 'Purchase Order',
          referenceNo: 'PO-000004',
          status: PurchaseOrderStatus.POSTED,
        },
      },
    });
  });

  it.each(['P2002', 'P2034'])('retries a concurrent allocation conflict (%s)', async (code) => {
    const { service, user, dto, transaction } = setup();
    jest.spyOn(numbering, 'resolveTransactionNumberForCompanyBranch').mockResolvedValue('PO-000004');
    transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('Concurrent save', { code, clientVersion: 'test' }));
    await expect(service.create(user, dto)).resolves.toHaveProperty('purchaseOrder.transNo', 'PO-000004');
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it('returns a conflict instead of an internal error after repeated contention', async () => {
    const { service, user, dto, transaction } = setup();
    transaction.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('Concurrent save', { code: 'P2034', clientVersion: 'test' }));
    await expect(service.create(user, dto)).rejects.toBeInstanceOf(ConflictException);
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('counts soft-deleted orders when checking a manually edited number', async () => {
    const { internals, findFirst } = setup();
    await expect(internals.ensureTransNo(1, 2, ' PO-000003 ', 9n)).rejects.toBeInstanceOf(ConflictException);
    expect(findFirst).toHaveBeenCalledWith({ where: { companyId: 1, branchUnitId: 2, transNo: 'PO-000003', NOT: { id: 9n } } });
  });
});
