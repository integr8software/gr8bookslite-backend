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

  it('includes approved and posted sales invoices as collection receipt copy candidates', async () => {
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
        where: expect.objectContaining({ status: { in: ['Approved', 'Posted'] } }),
      }),
    );
  });

  it('copies the selected invoice posting account and amount for both the list and workflow link', async () => {
    const where = { companyId: 1, branchUnitId: 7, deletedAt: null, status: { in: ['Approved', 'Posted'] } };
    const findMany = jest.fn().mockResolvedValue([
      {
        branchUnitId: 7,
        customerName: 'Tokyo Manji Gang',
        formValues: {
          accountEntries: [
            { id: 'legacy', accountCode: '1010201000', accountTitle: 'Accounts Receivable - Trade', debit: '100.00' },
            { id: 'accounts-receivable', accountCode: '2010001001', accountTitle: 'Accounts Payable - Trade', debit: '196,016.80' },
            { id: 'output-tax', accountCode: '2010002005', accountTitle: 'Output VAT', credit: '21,001.80' },
          ],
          resCenter: 'CORP',
        },
        grossAmount: 200000,
        id: 40n,
        invoiceDate: new Date('2026-10-12T00:00:00.000Z'),
        transactionNo: 'SI000001',
      },
    ]);
    const prisma = { salesInvoice: { count: jest.fn().mockResolvedValue(1), findMany } };
    const service = new CollectionReceiptCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, createMockCore());
    const user = { companyId: 1, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;

    const list = await service.findCandidates(user, { source: 'sales-invoice', branchUnitId: 7 });
    const linked = await service.findCandidates(user, { source: 'sales-invoice', branchUnitId: 7, sourceId: '40' });

    expect(findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where }));
    expect(findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { ...where, id: 40n } }));
    expect(linked.records).toEqual(list.records);
    expect(linked.records[0]).toMatchObject({
      accountCode: '2010001001',
      accountTitle: 'Accounts Payable - Trade',
      amount: 196016.8,
      responsibilityCenter: 'CORP',
      details: [],
    });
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

    expect(result.records[0]?.accountTitle).toBeUndefined();
    expect(result.records[0]?.accountCode).toBeUndefined();
    expect(result.records[0]?.sourceReferences).toEqual([
      expect.objectContaining({ moduleCode: 'SQ', moduleRefNo: 'SQ-00001', sourceRecordId: '10' }),
      expect.objectContaining({ moduleCode: 'SO', moduleRefNo: 'SO-00001', sourceRecordId: '20' }),
      expect.objectContaining({ moduleCode: 'DR', moduleRefNo: 'DR-00001', sourceRecordId: '30' }),
    ]);
  });
});
