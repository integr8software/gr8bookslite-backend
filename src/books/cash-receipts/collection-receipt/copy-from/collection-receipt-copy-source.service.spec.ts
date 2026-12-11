import { BillingInvoiceStatus, BillingStatus, BillingStatementStatus, CollectionReceiptStatus, Prisma, ServiceInvoiceStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import type { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { CollectionReceiptCopySourceService } from './collection-receipt-copy-source.service';

/** Official, Acknowledgement and Provisional Receipts that collected nothing from the invoice. */
const noOtherReceipts = () => ({
  officialReceipt: { findMany: jest.fn().mockResolvedValue([]) },
  acknowledgementReceipt: { findMany: jest.fn().mockResolvedValue([]) },
  provisionalReceipt: { findMany: jest.fn().mockResolvedValue([]) },
});

describe('CollectionReceiptCopySourceService', () => {
  const createMockCore = () =>
    ({
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 7 }),
    }) as unknown as CoreLookupService;

  it.each([
    ['billing', [BillingStatus.DRAFT, BillingStatus.FOR_APPROVAL, BillingStatus.POSTED]],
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

  it('offers only the unpaid balance of posted Billing Invoices with their receivable account', async () => {
    const billingInvoice = (id: bigint, transactionNo: string, grossAmount: number) => ({
      id,
      branchUnitId: 7,
      transactionNo,
      invoiceNo: null,
      documentDate: new Date('2026-11-01T00:00:00.000Z'),
      partyId: 3n,
      partyCodeSnapshot: 'CUST-3',
      partyNameSnapshot: 'Acme',
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal(1),
      grossAmount: new Prisma.Decimal(grossAmount),
      receivableAccount: { accountCode: 'AR-TRADE', accountTitle: 'Accounts Receivable - Trade' },
      remarks: null,
      details: [],
    });
    const findMany = jest.fn().mockResolvedValue([billingInvoice(2n, 'BI-2', 11200), billingInvoice(1n, 'BI-1', 500)]);
    const collectionFindMany = jest
      .fn()
      .mockResolvedValue([
        { details: [{ referenceNo: 'BI-2', grossAmount: new Prisma.Decimal(5000) }] },
        { details: [{ referenceNo: 'BI-1', grossAmount: new Prisma.Decimal(500) }] },
      ]);
    const prisma = { billingInvoice: { findMany }, collectionReceipt: { findMany: collectionFindMany } };
    const service = new CollectionReceiptCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, createMockCore());
    const user = { companyId: 1, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;

    const result = await service.findCandidates(user, { source: 'billing-invoice', branchUnitId: 7 });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: BillingInvoiceStatus.POSTED }) }));
    expect(collectionFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: CollectionReceiptStatus.POSTED }) }));
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      source: 'Billing Invoice',
      sourceNo: 'BI-2',
      amount: 6200,
      grossAmount: 6200,
      accountCode: 'AR-TRADE',
      accountTitle: 'Accounts Receivable - Trade',
    });
    expect(result.pagination.total).toBe(1);

    await service.findCandidates(user, { source: 'billing-invoice', branchUnitId: 7, sourceId: '2' });
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 2n, status: BillingInvoiceStatus.POSTED }) }));
  });

  it('includes approved and posted sales invoices as collection receipt copy candidates', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      ...noOtherReceipts(),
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

  it('copies only the unpaid balance of a posted Service Invoice and links its Service Quotation', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 50n,
        companyId: 1,
        branchUnitId: 7,
        transactionNo: 'SVI-50',
        invoiceNo: null,
        referenceNo: 'SQS-10',
        documentDate: new Date('2026-11-01T00:00:00.000Z'),
        partyId: 3n,
        partyCodeSnapshot: 'CUST-3',
        partyNameSnapshot: 'Acme',
        currencyCode: 'PHP',
        exchangeRate: new Prisma.Decimal(1),
        grossAmount: new Prisma.Decimal(100),
        receivableAccount: { accountCode: 'AR-TRADE', accountTitle: 'Accounts Receivable - Trade' },
        remarks: null,
        details: [],
      },
    ]);
    const prisma = {
      serviceInvoice: { findMany },
      collectionReceipt: { findMany: jest.fn().mockResolvedValue([{ details: [{ referenceNo: 'SVI-50', grossAmount: new Prisma.Decimal(40) }] }]) },
      serviceQuotation: { findMany: jest.fn().mockResolvedValue([{ id: 10n, transactionNo: 'SQS-10', quotationDate: new Date('2026-10-31T00:00:00.000Z') }]) },
    };
    const service = new CollectionReceiptCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, createMockCore());
    const user = { companyId: 1, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;

    const result = await service.findCandidates(user, { source: 'service-invoice', branchUnitId: 7, sourceId: '50' });

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: ServiceInvoiceStatus.POSTED, id: 50n }) }));
    expect(result.records[0]).toMatchObject({
      source: 'Service Invoice',
      sourceNo: 'SVI-50',
      amount: 60,
      accountCode: 'AR-TRADE',
      sourceReferences: [{ moduleCode: 'SQS', moduleRefNo: 'SQS-10', sourceRecordId: '10' }],
    });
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
          ewtAmount: '3,750.00',
        },
        grossAmount: 200000,
        id: 40n,
        invoiceDate: new Date('2026-10-12T00:00:00.000Z'),
        transactionNo: 'SI000001',
      },
    ]);
    const prisma = { ...noOtherReceipts(), salesInvoice: { count: jest.fn().mockResolvedValue(1), findMany } };
    const service = new CollectionReceiptCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, createMockCore());
    const user = { companyId: 1, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;

    const list = await service.findCandidates(user, { source: 'sales-invoice', branchUnitId: 7 });
    const linked = await service.findCandidates(user, { source: 'sales-invoice', branchUnitId: 7, sourceId: '40' });

    expect(findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where }));
    expect(findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({ where }));
    expect(linked.records).toEqual(list.records);
    expect(linked.records[0]).toMatchObject({
      accountCode: '2010001001',
      accountTitle: 'Accounts Payable - Trade',
      amount: 196016.8,
      responsibilityCenter: 'CORP',
      // CWT already deducted on the invoice; the collection must not withhold it again.
      invoiceCwtAmount: 3750,
      details: [],
    });
  });

  it('offers only the unpaid Sales Invoice amount after a posted Collection Receipt', async () => {
    const invoice = {
      branchUnitId: 7,
      customerName: 'Acme',
      formValues: {},
      grossAmount: 100,
      id: 40n,
      invoiceDate: new Date('2026-10-12T00:00:00.000Z'),
      transactionNo: 'SI-40',
    };
    const collectionReceiptFindMany = jest.fn().mockResolvedValue([{ details: [{ referenceNo: 'SI-40', grossAmount: new Prisma.Decimal(60) }] }]);
    const prisma = {
      ...noOtherReceipts(),
      salesInvoice: { findMany: jest.fn().mockResolvedValue([invoice]) },
      collectionReceipt: { findMany: collectionReceiptFindMany },
    };
    const service = new CollectionReceiptCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, createMockCore());
    const user = { companyId: 1, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;

    const partial = await service.findCandidates(user, { source: 'sales-invoice', branchUnitId: 7 });
    expect(partial.records[0]).toMatchObject({ sourceNo: 'SI-40', amount: 40, grossAmount: 40 });
    expect(collectionReceiptFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: CollectionReceiptStatus.POSTED }),
      }),
    );
    collectionReceiptFindMany.mockResolvedValueOnce([{ details: [{ referenceNo: 'SI-40', grossAmount: new Prisma.Decimal(100) }] }]);
    const settled = await service.findCandidates(user, { source: 'sales-invoice', branchUnitId: 7 });
    expect(settled.records).toEqual([]);
  });

  it('shows the first approved unpaid invoice for the same customer', async () => {
    const invoice = (id: bigint, approvedAt: Date) => ({
      branchUnitId: 7,
      customerName: 'Acme',
      formValues: {},
      grossAmount: 100,
      id,
      approvedAt,
      updatedAt: approvedAt,
      invoiceDate: new Date('2026-10-12T00:00:00.000Z'),
      transactionNo: `SI-${id}`,
    });
    const findCollections = jest.fn().mockResolvedValue([]);
    const prisma = {
      ...noOtherReceipts(),
      salesInvoice: { findMany: jest.fn().mockResolvedValue([invoice(2n, new Date('2026-10-12T10:00:00Z')), invoice(1n, new Date('2026-10-12T09:00:00Z'))]) },
      collectionReceipt: { findMany: findCollections },
    };
    const service = new CollectionReceiptCopySourceService({ persistence: prisma } as unknown as BooksPrismaService, createMockCore());
    const user = { companyId: 1, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;
    const first = await service.findCandidates(user, { source: 'sales-invoice', branchUnitId: 7 });
    expect(first.records.map((record) => record.sourceNo)).toEqual(['SI-1']);
    const skipped = await service.findCandidates(user, { source: 'sales-invoice', branchUnitId: 7, sourceId: '2' });
    expect(skipped.records).toEqual([]);
    findCollections.mockResolvedValueOnce([{ details: [{ referenceNo: 'SI-1', grossAmount: new Prisma.Decimal(100) }] }]);
    const next = await service.findCandidates(user, { source: 'sales-invoice', branchUnitId: 7 });
    expect(next.records.map((record) => record.sourceNo)).toEqual(['SI-2']);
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
      ...noOtherReceipts(),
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
