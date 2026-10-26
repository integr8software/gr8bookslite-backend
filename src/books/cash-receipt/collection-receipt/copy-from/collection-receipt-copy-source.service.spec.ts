import { BillingInvoiceStatus, BillingStatus, BillingStatementStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import type { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { CollectionReceiptCopySourceService } from './collection-receipt-copy-source.service';

describe('CollectionReceiptCopySourceService', () => {
  const createMockCore = () =>
    ({
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 7 }),
    }) as unknown as CoreLookupService;

  it.each([
    ['billing', [BillingStatus.DRAFT, BillingStatus.FOR_APPROVAL, BillingStatus.POSTED]],
    ['billing-invoice', [BillingInvoiceStatus.DRAFT, BillingInvoiceStatus.FOR_APPROVAL, BillingInvoiceStatus.POSTED]],
    ['billing-statement', [BillingStatementStatus.DRAFT, BillingStatementStatus.FOR_APPROVAL, BillingStatementStatus.POSTED]],
  ] as const)('includes draft, for-approval, and posted %s records as copy candidates', async (source, expectedStatuses) => {
    const findMany = jest.fn().mockResolvedValue([]);
    const model = { count: jest.fn().mockResolvedValue(0), findMany };
    const prisma = {
      billing: model,
      billingInvoice: model,
      billingStatement: model,
    };
    const prismaProvider = { persistence: prisma } as unknown as BooksPrismaService;
    const core = createMockCore();
    const service = new CollectionReceiptCopySourceService(prismaProvider, core);
    const user = {
      companyId: 1,
      id: 1,
      role: AppRole.SUPER_ADMIN,
      permissions: [],
    } as unknown as AuthUser;

    await service.findCandidates(user, { source });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: { in: expectedStatuses } }),
      }),
    );
  });

  it('includes approved sales invoices as collection receipt copy candidates', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      salesInvoice: { count: jest.fn().mockResolvedValue(0), findMany },
    };
    const prismaProvider = { persistence: prisma } as unknown as BooksPrismaService;
    const core = createMockCore();
    const service = new CollectionReceiptCopySourceService(prismaProvider, core);
    const user = {
      companyId: 1,
      id: 1,
      role: AppRole.SUPER_ADMIN,
      permissions: [],
    } as unknown as AuthUser;

    await service.findCandidates(user, { source: 'sales-invoice' });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'Approved' }),
      }),
    );
  });

  it('includes the prior SQ, SO, and DR identifiers when copying from a Sales Invoice', async () => {
    const salesInvoiceFindMany = jest.fn().mockResolvedValue([
      {
        branchUnitId: 7,
        customerName: 'Contoso Ltd.',
        formValues: { drNo: 'DR-00001', soNo: 'SO-00001' },
        grossAmount: 2500,
        id: 40n,
        invoiceDate: new Date('2026-10-12T00:00:00.000Z'),
        transactionNo: 'SI-00001',
      },
    ]);
    const prisma = {
      deliveryReceipt: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ documentDate: new Date('2026-10-11T00:00:00.000Z'), id: 30n, salesOrderNoSnapshot: 'SO-00001', transactionNo: 'DR-00001' }]),
      },
      salesInvoice: { count: jest.fn().mockResolvedValue(1), findMany: salesInvoiceFindMany },
      salesOrder: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { formValues: { referenceNo: 'SQ-00001' }, id: 20n, orderDate: new Date('2026-10-10T00:00:00.000Z'), transactionNo: 'SO-00001' },
          ]),
      },
      salesQuotation: {
        findMany: jest.fn().mockResolvedValue([{ id: 10n, quotationDate: new Date('2026-10-09T00:00:00.000Z'), transactionNo: 'SQ-00001' }]),
      },
    };
    const prismaProvider = { persistence: prisma } as unknown as BooksPrismaService;
    const core = createMockCore();
    const service = new CollectionReceiptCopySourceService(prismaProvider, core);
    const user = {
      companyId: 1,
      id: 1,
      role: AppRole.SUPER_ADMIN,
      permissions: [],
    } as unknown as AuthUser;

    const result = await service.findCandidates(user, { source: 'sales-invoice' });

    expect(result.records[0]?.sourceReferences).toEqual([
      expect.objectContaining({ moduleCode: 'SQ', moduleRefNo: 'SQ-00001', sourceRecordId: '10' }),
      expect.objectContaining({ moduleCode: 'SO', moduleRefNo: 'SO-00001', sourceRecordId: '20' }),
      expect.objectContaining({ moduleCode: 'DR', moduleRefNo: 'DR-00001', sourceRecordId: '30' }),
    ]);
  });
});
