import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { DeliveryReceiptService } from './delivery-receipt.service';
import { assertReceiptReadyForPosting } from './delivery-receipt-sales-order-balance';

jest.mock('../../system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
}));
jest.mock('./delivery-receipt-sales-order-balance', () => ({
  ...jest.requireActual('./delivery-receipt-sales-order-balance'),
  assertReceiptReadyForPosting: jest.fn(),
}));
jest.mock('../../sales/sales-flow-fifo', () => ({ assertFirstOrderForReceipt: jest.fn().mockResolvedValue(undefined) }));

describe('DeliveryReceiptService', () => {
  const user = { id: 9, companyId: 12, role: AppRole.SUPER_ADMIN } as AuthUser;
  const generateTemporaryNumber = jest.mocked(generateTemporaryTransactionNumberForCompanyBranch);

  beforeEach(() => {
    generateTemporaryNumber.mockReset().mockResolvedValue('DR-TMP-000001');
    jest.mocked(assertReceiptReadyForPosting).mockReset().mockResolvedValue(undefined);
  });

  it('creates a draft receipt with a generated number and maps its persisted form values', async () => {
    const create = jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 31n, ...data }));
    const tx = {
      deliveryReceipt: { create },
      deliveryReceiptSalesOrder: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 0 }) },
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
      resolveDeliveryReceiptSubmissionStatus: jest.fn().mockResolvedValue('Draft'),
    } as unknown as ApprovalManagementService;
    const service = new DeliveryReceiptService(prisma, core, approvalManagement);

    const result = await service.create(user, {
      branchUnitId: 4,
      customerName: '  Acme Trading  ',
      documentDate: '2026-10-08',
      deliveryDate: '2026-10-09',
      totalQuantity: 12,
      formValues: { referenceNo: 'REF-8' },
    });

    expect(generateTemporaryNumber).toHaveBeenCalledWith(tx, { branchUnitId: 4, companyId: 12, moduleCode: 'DR' }, expect.anything());
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        branchUnitId: 4,
        companyId: 12,
        createdByUserId: 9,
        customerName: 'Acme Trading',
        status: 'Draft',
        temporaryId: 'DR-TMP-000001',
        transactionNo: 'DR-TMP-000001',
        formValues: { referenceNo: 'REF-8', status: 'Draft', transactionNo: 'DR-TMP-000001' },
      }),
    });
    const persistedData = create.mock.calls[0][0].data;
    expect(persistedData.totalQuantity).toEqual(new Prisma.Decimal(12));
    expect(result.receipt).toMatchObject({
      id: '31',
      customerName: 'Acme Trading',
      deliveryDate: '2026-10-09',
      documentDate: '2026-10-08',
      status: 'Draft',
      transactionNo: 'DR-TMP-000001',
      totalQuantity: 12,
    });
    expect(result.receipt.formValues).toMatchObject({
      referenceNo: 'REF-8',
      status: 'Draft',
      transactionNo: 'DR-TMP-000001',
      vceName: 'Acme Trading',
      currency: 'PHP',
      exchangeRate: '1',
    });
    expect(core.createAuditLog).toHaveBeenCalledTimes(1);
    expect(core.createAuditLog).toHaveBeenCalledWith({
      data: {
        actorUserId: 9,
        companyId: 12,
        action: 'CREATE',
        entityType: 'DeliveryReceipt',
        entityId: '31',
        metadata: {
          description: 'Delivery Receipt DR-TMP-000001 was created.',
          module: 'Delivery Receipt',
          referenceNo: 'DR-TMP-000001',
          status: 'Draft',
        },
      },
    });
  });

  it('saves with or without attachments and leaves file data out of the list only', async () => {
    const file = (name: string) => ({ id: name, name, size: 3, type: 'application/pdf', dataUrl: 'data:application/pdf;base64,QUJD' });
    const files = { attachments: [file('dr.pdf')], proofOfDelivery: [file('pod.pdf')] };
    const existing = {
      id: 31n,
      branchUnitId: 4,
      customerName: 'Acme Trading',
      deliveryDate: new Date('2026-11-13'),
      documentDate: new Date('2026-11-13'),
      exchangeRate: new Prisma.Decimal(1),
      formValues: files,
      status: 'Draft',
      temporaryId: 'DR-TMP-000001',
      totalQuantity: new Prisma.Decimal(0),
      transactionNo: 'DR-TMP-000001',
    };
    const save = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...existing, ...data }));
    const tx = {
      deliveryReceipt: { create: save, update: save },
      deliveryReceiptSalesOrder: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      persistence: {
        deliveryReceipt: { findFirst: jest.fn().mockResolvedValue(existing), findMany: jest.fn().mockResolvedValue([existing]) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
      createAuditLog: jest.fn().mockResolvedValue({}),
      numberingReferences: jest.fn().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const approvalManagement = { resolveDeliveryReceiptSubmissionStatus: jest.fn().mockResolvedValue('Draft') } as unknown as ApprovalManagementService;
    const service = new DeliveryReceiptService(prisma, core, approvalManagement);
    const dto = (formValues: Record<string, unknown>) => ({
      branchUnitId: 4,
      customerName: 'Acme Trading',
      documentDate: '2026-11-13',
      deliveryDate: '2026-11-13',
      totalQuantity: 0,
      formValues,
    });

    for (const formValues of [files, { attachments: [], proofOfDelivery: [] }]) {
      expect((await service.create(user, dto(formValues))).receipt.formValues).toMatchObject(formValues);
      expect((await service.update(user, '31', dto(formValues))).receipt.formValues).toMatchObject(formValues);
      expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ formValues: expect.objectContaining(formValues) }) }));
    }

    expect((await service.findOne(user, '31')).receipt.formValues).toMatchObject(files);
    const list = await service.findAll(user);
    expect(list.receipts[0].formValues).toMatchObject({ attachments: [{ name: 'dr.pdf', size: 3 }], proofOfDelivery: [{ name: 'pod.pdf', size: 3 }] });
    expect(JSON.stringify(list)).not.toContain('dataUrl');
  });

  it('runs the delivery quantity checks (no stock check) before changing a receipt to Posted', async () => {
    const existing = {
      id: 31n,
      branchUnitId: 4,
      customerName: 'Acme Trading',
      deliveryDate: new Date('2026-11-13'),
      documentDate: new Date('2026-11-13'),
      exchangeRate: new Prisma.Decimal(1),
      formValues: { lineEntries: [{ itemId: '7', quantity: '2' }] },
      status: 'For Approval',
      totalQuantity: new Prisma.Decimal(2),
      transactionNo: 'DR-TMP-000001',
    };
    const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...existing, ...data }));
    const tx = {
      deliveryReceipt: { update },
      deliveryReceiptSalesOrder: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      persistence: {
        deliveryReceipt: { findFirst: jest.fn().mockResolvedValue(existing) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService;
    const service = new DeliveryReceiptService(prisma, core, {} as ApprovalManagementService);
    const result = await service.updateStatus(user, '31', { status: 'Posted' });
    expect(assertReceiptReadyForPosting).toHaveBeenCalledWith(tx, 12, 31n);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'Posted' }) }));
    expect(result.receipt.status).toBe('Posted');
  });

  it('keeps an edited numbered DR between the dates of its neighbor DR numbers', async () => {
    const existing = {
      id: 31n,
      branchUnitId: 4,
      customerName: 'Acme Trading',
      deliveryDate: new Date('2026-11-13'),
      documentDate: new Date('2026-11-13'),
      exchangeRate: new Prisma.Decimal(1),
      formValues: { lineEntries: [] },
      status: 'Posted',
      temporaryId: null,
      totalQuantity: new Prisma.Decimal(0),
      transactionNo: 'DR-0002',
    };
    const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...existing, ...data }));
    const tx = {
      deliveryReceipt: {
        update,
        findMany: jest.fn().mockResolvedValue([
          { id: 30n, transactionNo: 'DR-0001', temporaryId: null, documentDate: new Date('2026-11-10') },
          { id: 32n, transactionNo: 'DR-0003', temporaryId: null, documentDate: new Date('2026-11-15') },
        ]),
      },
      deliveryReceiptSalesOrder: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      persistence: {
        deliveryReceipt: { findFirst: jest.fn().mockResolvedValue(existing) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
    } as unknown as CoreLookupService;
    const approvalManagement = { resolveDeliveryReceiptSubmissionStatus: jest.fn().mockResolvedValue('Draft') } as unknown as ApprovalManagementService;
    const service = new DeliveryReceiptService(prisma, core, approvalManagement);
    const edit = (documentDate: string) =>
      service.update(user, '31', { branchUnitId: 4, customerName: 'Acme Trading', documentDate, deliveryDate: documentDate, totalQuantity: 0, formValues: {} });

    await expect(edit('2026-11-16')).rejects.toThrow('DR date must be on or before DR-0003 (2026-11-15).');
    await expect(edit('2026-11-09')).rejects.toThrow('DR date must be on or after DR-0001 (2026-11-10).');
    await expect(edit('2026-11-14')).resolves.toBeDefined();
    // Unchanged date: no neighbor lookup.
    tx.deliveryReceipt.findMany.mockClear();
    await edit('2026-11-13');
    expect(tx.deliveryReceipt.findMany).not.toHaveBeenCalled();
  });

  it('treats re-posting an already posted receipt as a no-op for stock (no second deduction)', async () => {
    const postedAt = new Date('2026-11-13T08:00:00.000Z');
    const existing = {
      id: 31n,
      branchUnitId: 4,
      customerName: 'Acme Trading',
      deliveryDate: new Date('2026-11-13'),
      documentDate: new Date('2026-11-13'),
      exchangeRate: new Prisma.Decimal(1),
      formValues: { lineEntries: [{ itemId: '7', quantity: '2' }] },
      postedAt,
      status: 'Posted',
      totalQuantity: new Prisma.Decimal(2),
      transactionNo: 'DR-0001',
    };
    const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...existing, ...data }));
    const tx = {
      deliveryReceipt: { update },
      deliveryReceiptSalesOrder: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      persistence: {
        deliveryReceipt: { findFirst: jest.fn().mockResolvedValue(existing) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService;
    const service = new DeliveryReceiptService(prisma, core, {} as ApprovalManagementService);

    await service.updateStatus(user, '31', { status: 'Posted' });

    expect(assertReceiptReadyForPosting).not.toHaveBeenCalled();
    expect(update.mock.calls[0][0].data).not.toHaveProperty('postedAt');
  });

  it('lets a role with view/create/update edit receipts but not cancel, uncancel, reverse or delete them', async () => {
    const billing = { id: 9, companyId: 12, role: AppRole.USER, permissions: ['DR:view', 'DR:create', 'DR:update'] } as AuthUser;
    const viewer = { ...billing, permissions: ['DR:view'] };
    const serviceFor = (status: string) => {
      const existing = {
        id: 31n,
        branchUnitId: 4,
        customerName: 'Acme Trading',
        deliveryDate: new Date('2026-11-13'),
        documentDate: new Date('2026-11-13'),
        exchangeRate: new Prisma.Decimal(1),
        formValues: {},
        status,
        totalQuantity: new Prisma.Decimal(0),
        transactionNo: 'DR-0001',
      };
      const tx = { deliveryReceipt: { update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...existing, ...data })) } };
      const prisma = {
        persistence: {
          deliveryReceipt: { findFirst: jest.fn().mockResolvedValue(existing) },
          $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
        },
      } as unknown as BooksPrismaService;
      const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService;
      return new DeliveryReceiptService(prisma, core, {} as ApprovalManagementService);
    };
    const dto = { branchUnitId: 4, customerName: 'Acme', documentDate: '2026-11-13', deliveryDate: '2026-11-13', totalQuantity: 0, formValues: {} };

    await expect(serviceFor('Draft').updateStatus(billing, '31', { status: 'For Approval' })).resolves.toBeDefined();
    await expect(serviceFor('Draft').updateStatus(billing, '31', { status: 'Cancelled' })).rejects.toThrow(ForbiddenException);
    await expect(serviceFor('Cancelled').updateStatus(billing, '31', { status: 'Draft' })).rejects.toThrow(ForbiddenException);
    await expect(serviceFor('Posted').reverse(billing, '31', { reason: 'Returned' })).rejects.toThrow(ForbiddenException);
    await expect(serviceFor('Draft').remove(billing, '31')).rejects.toThrow(ForbiddenException);
    await expect(serviceFor('Draft').create(viewer, dto)).rejects.toThrow(ForbiddenException);
    await expect(serviceFor('Draft').update(viewer, '31', dto)).rejects.toThrow(ForbiddenException);
  });

  describe('reverse', () => {
    const postedReceipt = {
      id: 31n,
      companyId: 12,
      branchUnitId: 4,
      customerName: 'Acme Trading',
      deliveryDate: new Date('2026-11-13'),
      documentDate: new Date('2026-11-13'),
      exchangeRate: new Prisma.Decimal(1),
      formValues: { status: 'Posted', lineEntries: [{ itemCode: 'ITEM-A', uom: 'PC', quantity: '2', sourceSalesOrderEntryId: '501' }] },
      salesOrderId: 7n,
      salesOrderNoSnapshot: 'SO-0001',
      status: 'Posted',
      totalQuantity: new Prisma.Decimal(2),
      transactionNo: 'DR-0001',
    };

    function createReverseService(existing: Record<string, unknown>, options: { invoiceNo?: string; updatedCount?: number } = {}) {
      let stored = { ...existing };
      const updateMany = jest.fn().mockImplementation(({ data }) => {
        stored = { ...stored, ...data };
        return Promise.resolve({ count: options.updatedCount ?? 1 });
      });
      const tx = {
        deliveryReceipt: {
          findFirst: jest.fn().mockResolvedValue(existing),
          updateMany,
          findFirstOrThrow: jest.fn(() => Promise.resolve(stored)),
          update: jest.fn(),
        },
        salesInvoiceDeliveryReceipt: {
          findFirst: jest.fn().mockResolvedValue(options.invoiceNo ? { salesInvoice: { transactionNo: options.invoiceNo } } : null),
        },
        salesOrderEntry: {
          findMany: jest.fn().mockResolvedValue([{ id: 501n, itemCode: 'ITEM-A', uom: 'PC', quantity: new Prisma.Decimal(4) }]),
        },
      };
      const prisma = {
        persistence: {
          deliveryReceipt: { findFirst: jest.fn().mockResolvedValue(existing) },
          $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
        },
      } as unknown as BooksPrismaService;
      const core = {
        assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
        createAuditLog: jest.fn().mockResolvedValue({}),
      } as unknown as CoreLookupService;
      return { service: new DeliveryReceiptService(prisma, core, {} as ApprovalManagementService), tx, core, updateMany };
    }

    it('moves a posted receipt to Cancelled once and writes a REVERSE audit with the reason and restored qty', async () => {
      const { service, core, updateMany } = createReverseService(postedReceipt);

      const result = await service.reverse(user, '31', { reason: '  Customer returned the goods. ' });

      expect(updateMany).toHaveBeenCalledWith({
        where: { id: 31n, companyId: 12, status: 'Posted', deletedAt: null },
        data: expect.objectContaining({
          status: 'Cancelled',
          formValues: expect.objectContaining({
            status: 'Cancelled',
            reversal: expect.objectContaining({ reason: 'Customer returned the goods.', reversedByUserId: 9 }),
          }),
        }),
      });
      expect(result.receipt.status).toBe('Cancelled');
      expect(core.createAuditLog).toHaveBeenCalledTimes(1);
      expect(core.createAuditLog).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'REVERSE',
          entityId: '31',
          metadata: expect.objectContaining({
            description: 'Delivery Receipt DR-0001 was reversed. Deliverable qty restored to Sales Order SO-0001.',
            reason: 'Customer returned the goods.',
            previousStatus: 'Posted',
            restoredQuantities: 'ITEM-A 2 PC',
            restoredTotalQuantity: 2,
          }),
        }),
      });
    });

    it('rejects a second reversal without writing another audit event', async () => {
      const reversed = {
        ...postedReceipt,
        status: 'Cancelled',
        formValues: { ...postedReceipt.formValues, status: 'Cancelled', reversal: { reason: 'Returned', reversedAt: '2026-11-20T00:00:00.000Z' } },
      };
      const { service, core, updateMany } = createReverseService(reversed);

      await expect(service.reverse(user, '31', { reason: 'Again' })).rejects.toThrow(new ConflictException('Delivery Receipt DR-0001 was already reversed.'));
      expect(updateMany).not.toHaveBeenCalled();
      expect(core.createAuditLog).not.toHaveBeenCalled();
    });

    it('rejects when a concurrent reversal already moved the receipt out of Posted', async () => {
      const { service, core } = createReverseService(postedReceipt, { updatedCount: 0 });

      await expect(service.reverse(user, '31', { reason: 'Returned' })).rejects.toThrow(ConflictException);
      expect(core.createAuditLog).not.toHaveBeenCalled();
    });

    it('only reverses posted receipts', async () => {
      const { service } = createReverseService({ ...postedReceipt, status: 'Draft' });

      await expect(service.reverse(user, '31', { reason: 'Returned' })).rejects.toThrow(
        new BadRequestException('Only a posted Delivery Receipt can be reversed.'),
      );
    });

    it('blocks reversal while a Sales Invoice uses the receipt', async () => {
      const { service, updateMany } = createReverseService(postedReceipt, { invoiceNo: 'SI-0009' });

      await expect(service.reverse(user, '31', { reason: 'Returned' })).rejects.toThrow(
        new BadRequestException('Cancel Sales Invoice SI-0009 before reversing this Delivery Receipt.'),
      );
      expect(updateMany).not.toHaveBeenCalled();
    });

    it('does not allow Undo Posted through the status endpoint', async () => {
      const { service } = createReverseService(postedReceipt);

      await expect(service.updateStatus(user, '31', { status: 'Draft' })).rejects.toThrow(
        new BadRequestException('Use Reverse to undo a posted Delivery Receipt.'),
      );
    });

    it('does not allow status changes on a reversed receipt', async () => {
      const reversed = { ...postedReceipt, status: 'Cancelled', formValues: { reversal: { reason: 'Returned' } } };
      const { service } = createReverseService(reversed);

      await expect(service.updateStatus(user, '31', { status: 'Draft' })).rejects.toThrow(
        new BadRequestException('A reversed Delivery Receipt cannot be changed.'),
      );
    });
  });
});
