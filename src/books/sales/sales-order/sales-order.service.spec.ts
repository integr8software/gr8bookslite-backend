import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ApprovalManagementService } from '../../../books/system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SalesOrderService } from './sales-order.service';

jest.mock('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
}));
jest.mock('../../../common/utils/audit-trail.util', () => ({
  getApprovalHistory: jest.fn(),
  getAuditTrail: jest.fn(),
  writeModuleAuditEvent: jest.fn().mockResolvedValue(undefined),
}));

describe('SalesOrderService', () => {
  const user = { id: 9, companyId: 12, role: AppRole.SUPER_ADMIN } as AuthUser;
  const generateTemporaryNumber = jest.mocked(generateTemporaryTransactionNumberForCompanyBranch);

  beforeEach(() => {
    generateTemporaryNumber.mockReset().mockResolvedValue('SO-TMP-000001');
  });

  function approvedOrderSetup(deliveryReceipts: unknown[] = []) {
    const existing = {
      id: 31n,
      branchUnitId: 4,
      companyId: 12,
      customerName: 'Acme Trading',
      formValues: {},
      grossAmount: new Prisma.Decimal(100),
      orderDate: new Date('2026-10-08'),
      status: 'Approved',
      temporaryId: 'SO-TMP-000001',
      transactionNo: 'SO000001',
      entries: [],
      deliveryReceiptLinks: deliveryReceipts.map((deliveryReceipt) => ({ deliveryReceipt: { salesOrderId: 31n, ...(deliveryReceipt as object) } })),
    };
    const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...existing, ...data }));
    const tx = {
      salesOrder: { update, findUniqueOrThrow: jest.fn().mockResolvedValue({ ...existing, status: 'FOR_APPROVAL' }) },
      salesOrderEntry: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const findFirst = jest.fn().mockResolvedValue(existing);
    const prisma = {
      persistence: {
        salesOrder: { findFirst },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
    } as unknown as CoreLookupService;
    const resolveSubmissionStatus = jest.fn().mockResolvedValue('FOR_APPROVAL');
    const service = new SalesOrderService(prisma, core, { resolveSalesOrderSubmissionStatus: resolveSubmissionStatus } as unknown as ApprovalManagementService);
    const dto = {
      branchUnitId: 4,
      customerName: 'Acme Trading',
      orderDate: '2026-10-09',
      grossAmount: 100,
      formValues: { items: [] },
    };
    return { dto, resolveSubmissionStatus, service, update };
  }

  it('sends an edited approved order back to approval and keeps its number', async () => {
    const { dto, resolveSubmissionStatus, service, update } = approvedOrderSetup();

    const result = await service.update(user, '31', dto);

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ approvedAt: null, status: 'DRAFT', transactionNo: 'SO000001' }),
      }),
    );
    expect(resolveSubmissionStatus).toHaveBeenCalled();
    expect(generateTemporaryNumber).not.toHaveBeenCalled();
    expect(result.order).toMatchObject({ status: 'For Approval', transNo: 'SO000001' });
  });

  it('still sends an approved order with a linked Delivery Receipt back to approval', async () => {
    const { dto, service, update } = approvedOrderSetup([{ id: 3n, transactionNo: 'DR000003', status: 'Posted' }]);

    const result = await service.update(user, '31', dto);

    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'DRAFT', transactionNo: 'SO000001' }) }));
    expect(result.order).toMatchObject({ status: 'For Approval' });
  });

  it('creates the order in the resolved approval state and maps it to the client contract', async () => {
    const createdOrder = {
      id: 31n,
      branchUnitId: 4,
      companyId: 12,
      customerName: 'Acme Trading',
      formValues: { partyCode: 'CUS-1' },
      grossAmount: new Prisma.Decimal(12500),
      orderDate: new Date('2026-10-08T00:00:00.000Z'),
      status: 'DRAFT',
      temporaryId: 'SO-TMP-000001',
      transactionNo: 'SO-TMP-000001',
    };
    const create = jest.fn().mockResolvedValue(createdOrder);
    const update = jest.fn().mockResolvedValue({ ...createdOrder, status: 'FOR_APPROVAL' });
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const discountFindFirst = jest.fn().mockResolvedValue({ id: 77n, valueType: 'PERCENTAGE', value: new Prisma.Decimal(10) });
    const findUniqueOrThrow = jest.fn().mockResolvedValue({
      ...createdOrder,
      status: 'FOR_APPROVAL',
      formValues: { partyCode: 'CUS-1' },
      entries: [
        {
          id: 501n,
          itemId: 'item-1',
          itemCode: 'ITM-1',
          barcode: null,
          itemName: 'Test item',
          itemCategory: null,
          quantity: new Prisma.Decimal(2),
          uom: 'PC',
          itemPrice: new Prisma.Decimal(100),
          grossAmount: new Prisma.Decimal(200),
          discountMaintenanceId: 77n,
          discountValueType: 'PERCENTAGE',
          discountRate: new Prisma.Decimal(10),
          discountAmount: new Prisma.Decimal(20),
          grossAfterDiscount: new Prisma.Decimal(180),
          vatable: true,
          vatInclusive: false,
          vatType: null,
          vatAmount: new Prisma.Decimal(21.6),
          ewtAmount: new Prisma.Decimal(0),
          netOfVatAmount: new Prisma.Decimal(180),
          netAmount: new Prisma.Decimal(201.6),
          responsibilityCenter: null,
        },
      ],
    });
    const tx = {
      salesOrder: { create, update, findUniqueOrThrow },
      salesOrderEntry: { deleteMany, createMany },
      discount: { findFirst: discountFindFirst },
    };
    const prisma = {
      persistence: {
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
      createAuditLog: jest.fn().mockResolvedValue({}),
      numberingReferences: jest.fn().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const resolveSubmissionStatus = jest.fn().mockResolvedValue('FOR_APPROVAL');
    const approvalManagement = { resolveSalesOrderSubmissionStatus: resolveSubmissionStatus } as unknown as ApprovalManagementService;
    const service = new SalesOrderService(prisma, core, approvalManagement);

    const result = await service.create(user, {
      branchUnitId: 4,
      customerName: '  Acme Trading  ',
      orderDate: '2026-10-08',
      grossAmount: 12500,
      formValues: {
        partyCode: 'CUS-1',
        items: [
          {
            itemId: 'item-1',
            itemCode: 'ITM-1',
            itemName: 'Test item',
            quantity: 2,
            uom: 'PC',
            itemPrice: 100,
            discountMaintenanceId: '77',
            discountValueType: 'Percentage',
            discountPercent: 10,
            ewtRate: 2,
            vatable: 'True',
            vatInclusive: 'False',
            ewtAmount: 0,
          },
        ],
      },
    });

    expect(generateTemporaryNumber).toHaveBeenCalledWith(tx, { branchUnitId: 4, companyId: 12, moduleCode: 'SO' }, expect.anything());
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        branchUnitId: 4,
        companyId: 12,
        customerName: 'Acme Trading',
        grossAmount: new Prisma.Decimal(12500),
        formValues: { partyCode: 'CUS-1' },
        status: 'DRAFT',
        temporaryId: 'SO-TMP-000001',
        transactionNo: 'SO-TMP-000001',
      }),
    });
    expect(resolveSubmissionStatus).toHaveBeenCalledWith(tx, createdOrder);
    expect(update).toHaveBeenCalledWith({ where: { id: 31n }, data: { status: 'FOR_APPROVAL' } });
    expect(discountFindFirst).toHaveBeenCalledWith({
      where: { id: 77n, companyId: 12, type: 'SALES', deletedAt: null },
      select: { id: true, valueType: true, value: true },
    });
    expect(deleteMany).toHaveBeenCalledWith({ where: { salesOrderId: 31n } });
    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          salesOrderId: 31n,
          lineNo: 1,
          discountMaintenanceId: 77n,
          discountValueType: 'PERCENTAGE',
          grossAmount: new Prisma.Decimal(200),
          discountAmount: new Prisma.Decimal(20),
          vatAmount: new Prisma.Decimal(21.6),
          ewtRate: new Prisma.Decimal(2),
          ewtAmount: new Prisma.Decimal(3.6),
          netOfVatAmount: new Prisma.Decimal(180),
          netAmount: new Prisma.Decimal(198),
        }),
      ],
    });
    expect(result.order).toMatchObject({
      id: '31',
      partyName: 'Acme Trading',
      transNo: 'SO-TMP-000001',
      status: 'For Approval',
      items: [{ itemCode: 'ITM-1', discountMaintenanceId: '77', netAmount: 201.6 }],
    });
  });

  function createUpdateService(deliveryReceipts: Array<{ formValues: Record<string, unknown> }> = [], postedInTransaction = false) {
    const itemInput = {
      id: '51',
      itemId: '7',
      itemCode: 'ITM-7',
      barcode: '',
      itemName: 'Monitor',
      itemCategory: 'Electronics',
      quantity: 1,
      uom: 'PC',
      itemPrice: 100,
      discountValueType: 'Percentage',
      discountPercent: 0,
      discountAmount: 0,
      vatable: 'False',
      vatInclusive: 'False',
      ewtRate: 0,
    };
    const savedEntry = {
      id: 51n,
      itemId: '7',
      itemCode: 'ITM-7',
      barcode: null,
      itemName: 'Monitor',
      itemCategory: 'Electronics',
      quantity: new Prisma.Decimal(1),
      uom: 'PC',
      itemPrice: new Prisma.Decimal(100),
      grossAmount: new Prisma.Decimal(100),
      discountMaintenanceId: null,
      discountValueType: 'PERCENTAGE',
      discountRate: new Prisma.Decimal(0),
      discountAmount: new Prisma.Decimal(0),
      grossAfterDiscount: new Prisma.Decimal(100),
      vatable: false,
      vatInclusive: false,
      vatType: null,
      vatAmount: new Prisma.Decimal(0),
      ewtRate: new Prisma.Decimal(0),
      ewtAmount: new Prisma.Decimal(0),
      netOfVatAmount: new Prisma.Decimal(100),
      netAmount: new Prisma.Decimal(100),
      responsibilityCenter: null,
    };
    const existing = {
      id: 31n,
      branchUnitId: 4,
      companyId: 12,
      customerName: 'Acme Trading',
      formValues: { partyCode: 'CUS-1', partyName: 'Acme Trading', prDate: '2026-10-08', remarks: '' },
      grossAmount: new Prisma.Decimal(100),
      orderDate: new Date('2026-10-08T00:00:00.000Z'),
      status: 'APPROVED',
      temporaryId: 'SO-TMP-000001',
      transactionNo: 'SO-000001',
      entries: [savedEntry],
      deliveryReceiptLinks: deliveryReceipts.map((deliveryReceipt) => ({ deliveryReceipt: { salesOrderId: 31n, ...(deliveryReceipt as object) } })),
    };
    let saved = existing;
    const update = jest.fn().mockImplementation(({ data }) => {
      saved = { ...saved, ...data };
      return Promise.resolve(saved);
    });
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const tx = {
      salesOrder: { update, findUniqueOrThrow: jest.fn().mockImplementation(() => Promise.resolve(saved)) },
      salesOrderEntry: { deleteMany, createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      deliveryReceipt: { findFirst: jest.fn().mockResolvedValue(postedInTransaction ? { id: 71n } : null) },
    };
    const findFirst = jest.fn().mockResolvedValue(existing);
    const prisma = {
      persistence: {
        salesOrder: { findFirst },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
      createAuditLog: jest.fn().mockResolvedValue({}),
      numberingReferences: jest.fn().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const approvalManagement = {
      resolveSalesOrderSubmissionStatus: jest.fn().mockResolvedValue('FOR_APPROVAL'),
    } as unknown as ApprovalManagementService;
    return { service: new SalesOrderService(prisma, core, approvalManagement), update, deleteMany, findFirst, itemInput };
  }

  it('keeps the issued SO number and status when saved without changes', async () => {
    const { service, update, itemInput } = createUpdateService();
    const result = await service.update(user, '31', {
      branchUnitId: 4,
      customerName: 'Acme Trading',
      orderDate: '2026-10-08',
      grossAmount: 100,
      formValues: { partyCode: 'CUS-1', partyName: 'Acme Trading', prDate: '2026-10-08', remarks: '', items: [itemInput] },
    });

    expect(update).not.toHaveBeenCalled();
    expect(generateTemporaryNumber).not.toHaveBeenCalled();
    expect(result.order.transNo).toBe('SO-000001');
    expect(result.order.status).toBe('APPROVED');
  });

  it('returns an edited issued SO to its temporary number', async () => {
    const { service, update, deleteMany, itemInput } = createUpdateService();
    const result = await service.update(user, '31', {
      branchUnitId: 4,
      customerName: 'Acme Trading',
      orderDate: '2026-10-08',
      grossAmount: 100,
      formValues: { partyCode: 'CUS-1', partyName: 'Acme Trading', prDate: '2026-10-08', remarks: 'Revised', items: [itemInput] },
    });

    expect(update).toHaveBeenCalledWith({ where: { id: 31n }, data: expect.objectContaining({ transactionNo: 'SO-TMP-000001' }) });
    expect(generateTemporaryNumber).not.toHaveBeenCalled();
    expect(result.order.transNo).toBe('SO-TMP-000001');
    expect(result.order.status).toBe('For Approval');
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('shows posted delivered quantity and preserves delivered line IDs on header edits', async () => {
    const { service, deleteMany, findFirst, itemInput } = createUpdateService([
      { formValues: { lineEntries: [{ sourceSalesOrderEntryId: '51', itemId: '7', itemCode: 'ITM-7', uom: 'PC', quantity: '0.4' }] } },
    ]);
    const result = await service.update(user, '31', {
      branchUnitId: 4,
      customerName: 'Acme Trading',
      orderDate: '2026-10-08',
      grossAmount: 100,
      formValues: { partyCode: 'CUS-1', partyName: 'Acme Trading', prDate: '2026-10-08', remarks: 'Revised', items: [itemInput] },
    });
    expect(result.order.items).toEqual([expect.objectContaining({ id: '51', deliveredQuantity: 0.4 })]);
    expect(result.order.hasPostedDeliveryReceipt).toBe(true);
    expect(deleteMany).not.toHaveBeenCalled();
    await service.findOne(user, '31');
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          deliveryReceiptLinks: {
            where: { deliveryReceipt: { status: 'Posted', deletedAt: null } },
            select: { deliveryReceipt: { select: { salesOrderId: true, formValues: true } } },
          },
        }),
      }),
    );
  });

  it('rejects line changes after a Delivery Receipt is posted', async () => {
    const { service, update, itemInput } = createUpdateService([{ formValues: { lineEntries: [{ sourceSalesOrderEntryId: '51', quantity: 1 }] } }]);
    await expect(
      service.update(user, '31', {
        branchUnitId: 4,
        customerName: 'Acme Trading',
        orderDate: '2026-10-08',
        grossAmount: 100,
        formValues: { partyCode: 'CUS-1', partyName: 'Acme Trading', prDate: '2026-10-08', remarks: '', items: [{ ...itemInput, quantity: 0.5 }] },
      }),
    ).rejects.toThrow('Sales Order lines cannot be changed after a Delivery Receipt is posted.');
    expect(update).not.toHaveBeenCalled();
  });

  it('rechecks posted receipts inside the edit transaction', async () => {
    const { service, deleteMany, itemInput } = createUpdateService([], true);
    await expect(
      service.update(user, '31', {
        branchUnitId: 4,
        customerName: 'Acme Trading',
        orderDate: '2026-10-08',
        grossAmount: 100,
        formValues: { partyCode: 'CUS-1', partyName: 'Acme Trading', prDate: '2026-10-08', remarks: '', items: [{ ...itemInput, quantity: 2 }] },
      }),
    ).rejects.toThrow('Sales Order lines cannot be changed after a Delivery Receipt is posted.');
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('calculates a manual fixed discount before extracting VAT from an inclusive SO line', async () => {
    const createdOrder = {
      id: 32n,
      branchUnitId: 4,
      companyId: 12,
      customerName: 'Acme Trading',
      formValues: {},
      grossAmount: new Prisma.Decimal(100),
      orderDate: new Date('2026-10-08T00:00:00.000Z'),
      status: 'DRAFT',
      temporaryId: 'SO-TMP-000001',
      transactionNo: 'SO-TMP-000001',
    };
    const create = jest.fn().mockResolvedValue(createdOrder);
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      salesOrder: {
        create,
        findUniqueOrThrow: jest.fn().mockResolvedValue({ ...createdOrder, entries: [] }),
      },
      salesOrderEntry: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany },
      discount: { findFirst: jest.fn() },
    };
    const prisma = {
      persistence: {
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
      createAuditLog: jest.fn().mockResolvedValue({}),
      numberingReferences: jest.fn().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const approvalManagement = {
      resolveSalesOrderSubmissionStatus: jest.fn().mockResolvedValue('DRAFT'),
    } as unknown as ApprovalManagementService;
    const service = new SalesOrderService(prisma, core, approvalManagement);

    await service.create(user, {
      branchUnitId: 4,
      customerName: 'Acme Trading',
      orderDate: '2026-10-08',
      grossAmount: 100,
      formValues: {
        items: [
          {
            quantity: 1,
            itemPrice: 100,
            discountValueType: 'Fixed',
            discountAmount: 25,
            vatable: 'True',
            vatInclusive: 'True',
            ewtRate: 5,
          },
        ],
      },
    });

    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          discountValueType: 'FIXED',
          discountAmount: new Prisma.Decimal(25),
          grossAfterDiscount: new Prisma.Decimal(75),
          vatAmount: new Prisma.Decimal(8.04),
          ewtRate: new Prisma.Decimal(5),
          ewtAmount: new Prisma.Decimal(3.35),
          netAmount: new Prisma.Decimal(71.65),
        }),
      ],
    });
    const savedEntry = createMany.mock.calls[0]?.[0].data[0];
    expect(Number(savedEntry.netOfVatAmount)).toBeCloseTo(66.96, 4);
  });

  it('limits a quotation-linked SO to the SQ quantity not yet committed by other SOs', async () => {
    const quotation = {
      id: 40n,
      companyId: 12,
      branchUnitId: 4,
      transactionNo: 'SQ000040',
      status: 'Approved',
      customerName: 'Acme Trading',
      formValues: { partyCode: 'CUS-1' },
      entries: [
        {
          id: 401n,
          itemId: 'item-1',
          itemCode: 'ITM-1',
          itemName: 'Test item',
          uom: 'PC',
          quantity: new Prisma.Decimal(3),
          discountMaintenanceId: null,
          discountValueType: 'PERCENTAGE',
          discountAmount: new Prisma.Decimal(0),
          discountRate: new Prisma.Decimal(0),
        },
      ],
    };
    const priorOrders: unknown[] = [];
    const create = jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 31n, ...data }));
    const tx = {
      salesQuotation: { findFirst: jest.fn().mockResolvedValue(quotation) },
      salesOrder: {
        findMany: jest.fn().mockImplementation(() => Promise.resolve(priorOrders)),
        create,
        update: jest.fn(),
        findUniqueOrThrow: jest.fn().mockImplementation(() =>
          Promise.resolve({
            id: 31n,
            branchUnitId: 4,
            customerName: 'Acme Trading',
            formValues: {},
            orderDate: new Date('2026-11-18'),
            status: 'DRAFT',
            transactionNo: 'SO-TMP-000001',
            entries: [],
          }),
        ),
      },
      salesOrderEntry: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      discount: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const transaction = jest.fn((callback: (client: typeof tx) => unknown) => callback(tx));
    const prisma = { persistence: { $transaction: transaction } } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
      numberingReferences: jest.fn().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const approvalManagement = { resolveSalesOrderSubmissionStatus: jest.fn().mockResolvedValue('DRAFT') } as unknown as ApprovalManagementService;
    const service = new SalesOrderService(prisma, core, approvalManagement);
    const save = (quantity: number) =>
      service.create(user, {
        branchUnitId: 4,
        customerName: 'Acme Trading',
        orderDate: '2026-11-18',
        grossAmount: quantity * 100,
        formValues: {
          sourceQuotationId: '40',
          referenceNo: 'SQ000040',
          items: [{ itemId: 'item-1', itemCode: 'ITM-1', uom: 'PC', quantity, itemPrice: 100, sourceQuotationEntryId: '401' }],
        },
      });

    await expect(save(4)).rejects.toThrow('remaining quotation balance');
    await save(3);
    expect(create).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenLastCalledWith(expect.any(Function), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    priorOrders.push({
      id: 30n,
      formValues: { sourceQuotationEntryIds: ['401'] },
      entries: [{ id: 300n, itemId: 'item-1', itemCode: 'ITM-1', uom: 'PC', quantity: new Prisma.Decimal(2) }],
    });
    await expect(save(2)).rejects.toThrow('remaining quotation balance');
    await save(1);
    expect(create).toHaveBeenCalledTimes(2);
  });
});
