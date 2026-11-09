import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ApprovalManagementService } from '../../system-administration/approval-management/approval-management.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { DeliveryReceiptService } from './delivery-receipt.service';
import { assertDeliveryReceiptWithinOrder } from './delivery-receipt-fulfillment';

jest.mock('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
}));

describe('DeliveryReceiptService', () => {
  const user = { id: 9, companyId: 12, role: AppRole.SUPER_ADMIN } as AuthUser;
  const generateTemporaryNumber = jest.mocked(generateTemporaryTransactionNumberForCompanyBranch);

  beforeEach(() => {
    generateTemporaryNumber.mockReset().mockResolvedValue('DR-TMP-000001');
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
  });

  it('allows a later Delivery Receipt only up to the quantity left by posted receipts', async () => {
    const tx = {
      salesOrder: {
        findFirst: jest.fn().mockResolvedValue({
          entries: [{ id: 31n, itemCode: 'ITEM-1', itemName: 'Item 1', uom: 'PC', quantity: new Prisma.Decimal(10) }],
        }),
      },
      deliveryReceipt: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { formValues: { lineEntries: [{ sourceSalesOrderEntryId: '31', itemCode: 'ITEM-1', name: 'Item 1', uom: 'PC', quantity: '6' }] } },
          ]),
      },
    } as unknown as Prisma.TransactionClient;

    await expect(
      assertDeliveryReceiptWithinOrder(tx, 12, 21n, {
        lineEntries: [{ sourceSalesOrderEntryId: '31', itemCode: 'ITEM-1', name: 'Item 1', uom: 'PC', quantity: '4' }],
      }),
    ).resolves.toBeUndefined();
    await expect(
      assertDeliveryReceiptWithinOrder(tx, 12, 21n, {
        lineEntries: [{ sourceSalesOrderEntryId: '31', itemCode: 'ITEM-1', name: 'Item 1', uom: 'PC', quantity: '5' }],
      }),
    ).rejects.toThrow('exceeds the remaining Sales Order quantity');
    expect(tx.deliveryReceipt.findMany).toHaveBeenCalledWith({
      where: { companyId: 12, salesOrderId: 21n, status: 'Posted', deletedAt: null },
      select: { formValues: true },
    });
  });
});
