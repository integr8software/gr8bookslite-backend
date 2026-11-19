import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ApprovalManagementService } from '../../../books/system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SalesQuotationService } from './sales-quotation.service';

jest.mock('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
}));

describe('SalesQuotationService', () => {
  const user = { id: 9, companyId: 12, role: AppRole.SUPER_ADMIN } as AuthUser;
  const generateTemporaryNumber = jest.mocked(generateTemporaryTransactionNumberForCompanyBranch);

  beforeEach(() => {
    generateTemporaryNumber.mockReset().mockResolvedValue('SQ-TMP-000001');
  });

  it('keeps an approved quotation number and status when edited', async () => {
    const existing = {
      id: 31n,
      branchUnitId: 4,
      companyId: 12,
      customerName: 'Acme Trading',
      formValues: {},
      grossAmount: new Prisma.Decimal(100),
      quotationDate: new Date('2026-10-08'),
      status: 'Approved',
      temporaryId: 'SQ-TMP-000001',
      transactionNo: 'SQ000001',
      entries: [],
    };
    const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...existing, ...data }));
    const tx = {
      salesOrder: { findMany: jest.fn().mockResolvedValue([]) },
      salesQuotation: { update, findUniqueOrThrow: jest.fn().mockResolvedValue(existing) },
      salesQuotationEntry: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      persistence: {
        salesQuotation: { findFirst: jest.fn().mockResolvedValue(existing) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
    } as unknown as CoreLookupService;
    const resolveSubmissionStatus = jest.fn();
    const service = new SalesQuotationService(prisma, core, {
      resolveSalesQuotationSubmissionStatus: resolveSubmissionStatus,
    } as unknown as ApprovalManagementService);

    const result = await service.update(user, '31', {
      branchUnitId: 4,
      customerName: 'Acme Trading',
      quotationDate: '2026-10-09',
      grossAmount: 100,
      transactionNo: 'SQ-TMP-999999',
      status: 'Draft',
      formValues: { items: [] },
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'Approved', transactionNo: 'SQ000001' }),
      }),
    );
    expect(resolveSubmissionStatus).not.toHaveBeenCalled();
    expect(generateTemporaryNumber).not.toHaveBeenCalled();
    expect(result.quotation).toMatchObject({ status: 'Approved', transNo: 'SQ000001' });
  });

  it('creates the quotation in the resolved approval state and maps it to the client contract', async () => {
    const createdQuotation = {
      id: 31n,
      branchUnitId: 4,
      companyId: 12,
      customerName: 'Acme Trading',
      formValues: { items: [{ itemCode: 'ITM-1' }] },
      grossAmount: new Prisma.Decimal(12500),
      quotationDate: new Date('2026-10-08T00:00:00.000Z'),
      status: 'DRAFT',
      temporaryId: 'SQ-TMP-000001',
      transactionNo: 'SQ-TMP-000001',
    };
    const create = jest.fn().mockResolvedValue(createdQuotation);
    const update = jest.fn().mockResolvedValue({ ...createdQuotation, status: 'FOR_APPROVAL' });
    const findUniqueOrThrow = jest.fn().mockResolvedValue({ ...createdQuotation, status: 'FOR_APPROVAL', entries: [] });
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const findDiscount = jest.fn().mockResolvedValue(null);
    const auditCreate = jest.fn().mockResolvedValue({});
    const tx = {
      salesOrder: { findMany: jest.fn().mockResolvedValue([]) },
      salesQuotation: { create, update, findUniqueOrThrow },
      salesQuotationEntry: { findMany: jest.fn().mockResolvedValue([]), deleteMany, createMany },
      discount: { findFirst: findDiscount },
      auditLog: { create: auditCreate },
    };
    const prisma = {
      persistence: {
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
      createAuditLog: auditCreate,
      numberingReferences: jest.fn().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const resolveSubmissionStatus = jest.fn().mockResolvedValue('FOR_APPROVAL');
    const approvalManagement = { resolveSalesQuotationSubmissionStatus: resolveSubmissionStatus } as unknown as ApprovalManagementService;
    const service = new SalesQuotationService(prisma, core, approvalManagement);

    const result = await service.create(user, {
      branchUnitId: 4,
      transactionNo: 'SQ-CLIENT-000001',
      customerName: '  Acme Trading  ',
      quotationDate: '2026-10-08',
      grossAmount: 12500,
      status: 'Draft',
      formValues: { items: [{ itemCode: 'ITM-1' }] },
    });

    expect(generateTemporaryNumber).toHaveBeenCalledWith(tx, { branchUnitId: 4, companyId: 12, moduleCode: 'SQ' }, expect.anything());
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        branchUnitId: 4,
        companyId: 12,
        customerName: 'Acme Trading',
        grossAmount: new Prisma.Decimal(12500),
        status: 'DRAFT',
        temporaryId: 'SQ-TMP-000001',
        transactionNo: 'SQ-TMP-000001',
        formValues: {},
      }),
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ salesQuotationId: 31n, lineNo: 1, itemCode: 'ITM-1' })],
    });
    expect(resolveSubmissionStatus).toHaveBeenCalledWith(tx, createdQuotation);
    expect(update).toHaveBeenCalledWith({ where: { id: 31n }, data: { status: 'FOR_APPROVAL' } });
    expect(result.quotation).toMatchObject({
      id: '31',
      partyName: 'Acme Trading',
      transNo: 'SQ-TMP-000001',
      status: 'For Approval',
      items: [{ itemCode: 'ITM-1' }],
    });
  });

  it('keeps the issued quotation number when nothing changed', async () => {
    const savedEntry = {
      id: 51n,
      itemId: '7',
      itemCode: 'ITM-7',
      barcode: null,
      itemName: 'Monitor',
      itemCategory: 'Electronics',
      quantity: new Prisma.Decimal(3),
      uom: 'PC',
      itemPrice: new Prisma.Decimal(100),
      grossAmount: new Prisma.Decimal(300),
      discountMaintenanceId: null,
      discountValueType: 'PERCENTAGE',
      discountRate: new Prisma.Decimal(10),
      discountAmount: new Prisma.Decimal(30),
      grossAfterDiscount: new Prisma.Decimal(270),
      vatable: true,
      vatInclusive: false,
      vatType: null,
      vatAmount: new Prisma.Decimal(32.4),
      ewtRate: new Prisma.Decimal(2),
      ewtAmount: new Prisma.Decimal(5.4),
      netOfVatAmount: new Prisma.Decimal(270),
      netAmount: new Prisma.Decimal(297),
      responsibilityCenter: null,
    };
    const existing = {
      id: 31n,
      branchUnitId: 4,
      companyId: 12,
      customerName: 'Acme Trading',
      formValues: { partyName: 'Acme Trading', prDate: '2026-10-08', remarks: '' },
      grossAmount: new Prisma.Decimal(300),
      quotationDate: new Date('2026-10-08T00:00:00.000Z'),
      status: 'FOR_APPROVAL',
      temporaryId: 'SQ-TMP-000001',
      transactionNo: 'SQ-000001',
      entries: [savedEntry],
    };
    const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...existing, ...data }));
    const findUniqueOrThrow = jest.fn().mockImplementation(() => Promise.resolve({ ...existing, status: 'FOR_APPROVAL' }));
    const tx = {
      salesOrder: { findMany: jest.fn().mockResolvedValue([]) },
      salesQuotation: { update, findUniqueOrThrow },
      salesQuotationEntry: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      persistence: {
        salesQuotation: { findFirst: jest.fn().mockResolvedValue(existing) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
      createAuditLog: jest.fn().mockResolvedValue({}),
    } as unknown as CoreLookupService;
    const approvalManagement = {
      resolveSalesQuotationSubmissionStatus: jest.fn().mockResolvedValue('FOR_APPROVAL'),
    } as unknown as ApprovalManagementService;
    const service = new SalesQuotationService(prisma, core, approvalManagement);

    const result = await service.update(user, '31', {
      branchUnitId: 4,
      transactionNo: 'SQ-000001',
      customerName: 'Acme Trading',
      quotationDate: '2026-10-08',
      grossAmount: 300,
      status: 'For Approval',
      formValues: {
        partyName: 'Acme Trading',
        prDate: '2026-10-08',
        remarks: '',
        items: [
          {
            id: '51',
            itemId: '7',
            itemCode: 'ITM-7',
            barcode: '',
            itemName: 'Monitor',
            itemCategory: 'Electronics',
            quantity: 3,
            uom: 'PC',
            itemPrice: 100,
            discountValueType: 'Percentage',
            discountPercent: 10,
            discountAmount: 30,
            vatable: 'True',
            vatInclusive: 'False',
            ewtRate: 2,
          },
        ],
      },
    });

    expect(update).not.toHaveBeenCalled();
    expect(generateTemporaryNumber).not.toHaveBeenCalled();
    expect(result.quotation.transNo).toBe('SQ-000001');
  });

  it('returns an edited issued quotation to its temporary number', async () => {
    const existing = {
      id: 31n,
      branchUnitId: 4,
      companyId: 12,
      customerName: 'Acme Trading',
      formValues: { remarks: '' },
      grossAmount: new Prisma.Decimal(12500),
      quotationDate: new Date('2026-10-08T00:00:00.000Z'),
      status: 'FOR_APPROVAL',
      temporaryId: 'SQ-TMP-000001',
      transactionNo: 'SQ-000001',
      entries: [],
    };
    let saved = existing;
    const update = jest.fn().mockImplementation(({ data }) => {
      saved = { ...saved, ...data };
      return Promise.resolve(saved);
    });
    const tx = {
      salesOrder: { findMany: jest.fn().mockResolvedValue([]) },
      salesQuotation: { update, findUniqueOrThrow: jest.fn().mockImplementation(() => Promise.resolve(saved)) },
      salesQuotationEntry: { findMany: jest.fn().mockResolvedValue([]), deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      persistence: {
        salesQuotation: { findFirst: jest.fn().mockResolvedValue(existing) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 4 }),
      createAuditLog: jest.fn().mockResolvedValue({}),
    } as unknown as CoreLookupService;
    const approvalManagement = {
      resolveSalesQuotationSubmissionStatus: jest.fn().mockResolvedValue('FOR_APPROVAL'),
    } as unknown as ApprovalManagementService;
    const service = new SalesQuotationService(prisma, core, approvalManagement);

    const result = await service.update(user, '31', {
      branchUnitId: 4,
      transactionNo: 'SQ-000001',
      customerName: 'Acme Trading',
      quotationDate: '2026-10-08',
      grossAmount: 12500,
      status: 'For Approval',
      formValues: { remarks: 'Revised', items: [] },
    });

    expect(update).toHaveBeenCalledWith({ where: { id: 31n }, data: expect.objectContaining({ transactionNo: 'SQ-TMP-000001' }) });
    expect(generateTemporaryNumber).not.toHaveBeenCalled();
    expect(result.quotation.transNo).toBe('SQ-TMP-000001');
  });

  it('persists discount maintenance references and calculates VAT like Purchase Orders', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 2 });
    const findDiscount = jest.fn().mockResolvedValue({ id: 77n, valueType: 'PERCENTAGE', value: new Prisma.Decimal(10) });
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const tx = {
      salesOrder: { findMany: jest.fn().mockResolvedValue([]) },
      salesQuotationEntry: { findMany: jest.fn().mockResolvedValue([]), deleteMany, createMany },
      discount: { findFirst: findDiscount },
    };
    const service = new SalesQuotationService({ persistence: {} } as never, {} as never, {} as ApprovalManagementService) as unknown as {
      replaceEntries: (client: typeof tx, companyId: number, branchUnitId: number, salesQuotationId: bigint, items: unknown) => Promise<void>;
    };

    await service.replaceEntries(tx, 12, 4, 31n, [
      {
        itemCode: 'ITM-1',
        itemName: 'VAT-exclusive item',
        quantity: 2,
        itemPrice: 100,
        discountMaintenanceId: '77',
        discountValueType: 'Percentage',
        discountPercent: 10,
        ewtRate: 2,
        vatable: 'True',
        vatInclusive: 'False',
      },
      {
        itemCode: 'ITM-2',
        itemName: 'VAT-inclusive item',
        quantity: 1,
        itemPrice: 100,
        discountValueType: 'Fixed',
        discountAmount: 25,
        vatable: 'True',
        vatInclusive: 'True',
      },
    ]);

    const savedEntries = createMany.mock.calls[0]?.[0].data;
    expect(findDiscount).toHaveBeenCalledWith({
      where: { id: 77n, companyId: 12, type: 'SALES', deletedAt: null },
      select: { id: true, valueType: true, value: true },
    });
    expect(savedEntries[0]).toMatchObject({ discountMaintenanceId: 77n, discountValueType: 'PERCENTAGE' });
    expect(Number(savedEntries[0].discountRate)).toBe(10);
    expect(Number(savedEntries[0].discountAmount)).toBe(20);
    expect(Number(savedEntries[0].vatAmount)).toBe(21.6);
    expect(Number(savedEntries[0].ewtRate)).toBe(2);
    expect(Number(savedEntries[0].ewtAmount)).toBe(3.6);
    expect(Number(savedEntries[0].netOfVatAmount)).toBe(180);
    expect(Number(savedEntries[0].netAmount)).toBe(198);
    expect(savedEntries[1]).toMatchObject({ discountMaintenanceId: null, discountValueType: 'FIXED' });
    expect(Number(savedEntries[1].discountAmount)).toBe(25);
    expect(Number(savedEntries[1].vatAmount)).toBe(8.04);
    expect(Number(savedEntries[1].netOfVatAmount)).toBeCloseTo(66.96);
    expect(Number(savedEntries[1].netAmount)).toBe(75);
  });

  it('keeps existing entry IDs on edit so linked Sales Orders still match their source lines', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 2 });
    const tx = {
      salesQuotationEntry: { findMany: jest.fn().mockResolvedValue([{ id: 11n }]), deleteMany: jest.fn().mockResolvedValue({ count: 1 }), createMany },
      discount: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new SalesQuotationService({ persistence: {} } as never, {} as never, {} as ApprovalManagementService) as unknown as {
      replaceEntries: (client: typeof tx, companyId: number, branchUnitId: number, salesQuotationId: bigint, items: unknown) => Promise<void>;
    };

    await service.replaceEntries(tx, 12, 4, 31n, [
      { id: '11', itemCode: 'ITM-1', itemName: 'Kept', quantity: 3, itemPrice: 100 },
      { id: 'draft-row-2', itemCode: 'ITM-2', itemName: 'New', quantity: 1, itemPrice: 50 },
    ]);

    const [kept, added] = createMany.mock.calls[0][0].data;
    expect(kept.id).toBe(11n);
    expect(added.id).toBeUndefined();
  });
});
