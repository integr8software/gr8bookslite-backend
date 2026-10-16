import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SalesInvoiceService } from './sales-invoice.service';

jest.mock('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
}));

describe('SalesInvoiceService', () => {
  const generateTemporaryNumber = jest.mocked(generateTemporaryTransactionNumberForCompanyBranch);

  beforeEach(() => {
    generateTemporaryNumber.mockReset().mockResolvedValue('SI-TMP-000021');
  });

  it('creates an invoice and its audit event atomically using normalized header values', async () => {
    const now = new Date('2026-10-05T00:00:00.000Z');
    const createdRecord = {
      id: 21n,
      transactionNo: 'SI-TMP-000021',
      customerName: 'Acme Ltd.',
      invoiceDate: now,
      dueDate: now,
      grossAmount: new Prisma.Decimal(1250),
      partyId: null,
      partyAddressId: null,
      contactPersonSnapshot: null,
      contactNoSnapshot: null,
      addressSnapshot: null,
      projectId: null,
      termId: null,
      responsibilityCenterId: null,
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      salesPersonnel: null,
      remarks: 'Test',
      status: 'Draft',
      formValues: { remarks: 'Test', invoiceNo: 'SI-TMP-000021', transNo: 'SI-TMP-000021' },
      attachments: [],
      createdAt: now,
      updatedAt: now,
    };
    const salesInvoiceCreate = jest.fn().mockResolvedValue(createdRecord);
    const auditLogCreate = jest.fn().mockResolvedValue({});
    const transactionClient = {
      salesInvoice: { create: salesInvoiceCreate },
    };
    const transaction = jest.fn(async (callback: (tx: typeof transactionClient) => Promise<unknown>) => callback(transactionClient));
    const prisma = {
      persistence: {
        $transaction: transaction,
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 7 }),
      createAuditLog: auditLogCreate,
      numberingReferences: jest.fn().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const service = new SalesInvoiceService(prisma, core);
    const user = { id: 5, companyId: 3, role: AppRole.SUPER_ADMIN } as AuthUser;

    const result = await service.create(user, {
      branchUnitId: 7,
      transactionNo: ' SI-000021 ',
      customerName: ' Acme Ltd. ',
      invoiceDate: now.toISOString(),
      dueDate: now.toISOString(),
      grossAmount: 1250,
      status: 'Draft',
      formValues: { remarks: 'Test' },
      attachments: [],
    });

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(salesInvoiceCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        companyId: 3,
        branchUnitId: 7,
        transactionNo: 'SI-TMP-000021',
        formValues: { remarks: 'Test', invoiceNo: 'SI-TMP-000021', transNo: 'SI-TMP-000021' },
        customerName: 'Acme Ltd.',
        status: 'Draft',
      }),
    });
    expect(auditLogCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        companyId: 3,
        entityType: 'SalesInvoice',
        entityId: '21',
        action: 'CREATE',
      }),
    });
    expect(generateTemporaryNumber).toHaveBeenCalledWith(transactionClient, { branchUnitId: 7, companyId: 3, moduleCode: 'SI' }, expect.anything());
    expect(result).toMatchObject({ message: 'Sales invoice created.', invoice: { id: '21', transactionNo: 'SI-TMP-000021' } });
    expect(result.invoice.formValues).toMatchObject({ invoiceNo: 'SI-TMP-000021', transNo: 'SI-TMP-000021' });
  });

  it('rejects creating an invoice that references a delivery receipt which is not posted', async () => {
    const deliveryReceiptFindMany = jest.fn().mockResolvedValue([{ transactionNo: 'DR-000021', status: 'Draft' }]);
    const salesInvoiceCreate = jest.fn();
    const transactionClient = {
      deliveryReceipt: { findMany: deliveryReceiptFindMany },
      salesInvoice: { create: salesInvoiceCreate },
    };
    const prisma = {
      persistence: {
        $transaction: jest.fn(async (callback: (tx: typeof transactionClient) => Promise<unknown>) => callback(transactionClient)),
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 7 }),
      createAuditLog: jest.fn().mockResolvedValue({}),
      numberingReferences: jest.fn().mockReturnValue({}),
    } as unknown as CoreLookupService;
    const service = new SalesInvoiceService(prisma, core);
    const user = { id: 5, companyId: 3, role: AppRole.SUPER_ADMIN } as AuthUser;

    await expect(
      service.create(user, {
        branchUnitId: 7,
        transactionNo: 'SI-000021',
        customerName: 'Acme Ltd.',
        invoiceDate: '2026-10-05T00:00:00.000Z',
        dueDate: '2026-10-05T00:00:00.000Z',
        grossAmount: 1250,
        status: 'Draft',
        formValues: { drNo: 'DR-000021' },
      }),
    ).rejects.toThrow('Approve the Delivery Receipt before proceeding to Sales Invoice: DR-000021.');

    expect(deliveryReceiptFindMany).toHaveBeenCalledWith({
      where: {
        branchUnitId: 7,
        companyId: 3,
        deletedAt: null,
        transactionNo: { in: ['DR-000021'] },
      },
      select: { id: true, status: true, transactionNo: true },
    });
    expect(salesInvoiceCreate).not.toHaveBeenCalled();
    expect(generateTemporaryNumber).not.toHaveBeenCalled();
  });
});
