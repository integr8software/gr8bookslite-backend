import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { DeliveryReceiptService } from './delivery-receipt.service';
import { assertReceiptStockAvailable } from '../warehouse-stock/warehouse-stock-balance';

jest.mock('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
}));
jest.mock('../warehouse-stock/warehouse-stock-balance', () => ({ assertReceiptStockAvailable: jest.fn() }));
jest.mock('../../sales/sales-flow-fifo', () => ({ assertFirstOrderForReceipt: jest.fn().mockResolvedValue(undefined) }));

describe('DeliveryReceiptService', () => {
  const user = { id: 9, companyId: 12, role: AppRole.SUPER_ADMIN } as AuthUser;
  const generateTemporaryNumber = jest.mocked(generateTemporaryTransactionNumberForCompanyBranch);

  beforeEach(() => {
    generateTemporaryNumber.mockReset().mockResolvedValue('DR-TMP-000001');
    jest.mocked(assertReceiptStockAvailable).mockReset().mockResolvedValue(undefined);
  });

  it('creates a draft receipt with a generated number and maps its persisted form values', async () => {
    const create = jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 31n, ...data }));
    const tx = { deliveryReceipt: { create } };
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

  it('checks stock before changing a receipt to Posted', async () => {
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
    const tx = { deliveryReceipt: { update } };
    const prisma = {
      persistence: {
        deliveryReceipt: { findFirst: jest.fn().mockResolvedValue(existing) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      },
    } as unknown as BooksPrismaService;
    const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService;
    const service = new DeliveryReceiptService(prisma, core, {} as ApprovalManagementService);
    const result = await service.updateStatus(user, '31', { status: 'Posted' });
    expect(assertReceiptStockAvailable).toHaveBeenCalledWith(tx, 12, 31n);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'Posted' }) }));
    expect(result.receipt.status).toBe('Posted');
  });
});
