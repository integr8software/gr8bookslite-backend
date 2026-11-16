import { Prisma } from '#gr8neo/prisma/books';
import { assertFirstQuotationForOrder, assertFirstOrderForReceipt, assertFirstReceiptForInvoice, assertFirstInvoiceForCollection } from './sales-flow-fifo';

const first = new Date('2026-11-01T09:00:00Z');
const second = new Date('2026-11-01T10:00:00Z');

describe('FIFO across the sales copy flow', () => {
  it('holds a newer SQ until the older approved SQ is allocated', async () => {
    const quote = (id: bigint, approvedAt: Date) => ({
      id,
      approvedAt,
      updatedAt: approvedAt,
      branchUnitId: 2,
      transactionNo: `SQ-${id}`,
      customerName: 'Acme',
      entries: [{ id: id * 10n, quantity: new Prisma.Decimal(1), itemCode: 'A', uom: 'PC' }],
    });
    const db = {
      salesOrder: {
        findFirst: jest.fn().mockResolvedValue({ id: 8n, branchUnitId: 2, customerName: 'Acme', formValues: { sourceQuotationId: '1' } }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      salesQuotation: { findMany: jest.fn().mockResolvedValue([quote(1n, second), quote(2n, first)]) },
    };
    await expect(assertFirstQuotationForOrder(db as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow('older Sales Quotation SQ-2');
    db.salesOrder.findMany.mockResolvedValueOnce([
      {
        id: 9n,
        status: 'Approved',
        formValues: { sourceQuotationId: '2', sourceQuotationEntryIds: ['20'] },
        entries: [{ id: 90n, quantity: new Prisma.Decimal(1), itemCode: 'A', uom: 'PC' }],
      },
    ]);
    await expect(assertFirstQuotationForOrder(db as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
  });

  it('does not block another customer with the same display name', async () => {
    const quote = (id: bigint, partyCode: string) => ({
      id,
      approvedAt: id === 1n ? first : second,
      updatedAt: second,
      transactionNo: `SQ-${id}`,
      customerName: 'Acme',
      formValues: { partyCode },
      entries: [{ id: id * 10n, quantity: new Prisma.Decimal(1), itemCode: 'A', uom: 'PC' }],
    });
    const db = {
      salesOrder: { findFirst: jest.fn().mockResolvedValue({ branchUnitId: 2, formValues: { sourceQuotationId: '2' } }) },
      salesQuotation: { findMany: jest.fn().mockResolvedValue([quote(1n, 'CUST-1'), quote(2n, 'CUST-2')]) },
    };
    await expect(assertFirstQuotationForOrder(db as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
  });

  it('holds a newer SO until the older approved SO is delivered', async () => {
    const order = (id: bigint, approvedAt: Date) => ({
      id,
      approvedAt,
      updatedAt: approvedAt,
      branchUnitId: 2,
      transactionNo: `SO-${id}`,
      customerName: 'Acme',
      entries: [{ id: id * 10n, quantity: new Prisma.Decimal(1), itemCode: 'A', uom: 'PC' }],
    });
    const db = {
      deliveryReceipt: {
        findFirst: jest.fn().mockResolvedValue({ salesOrderId: 2n, branchUnitId: 2 }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      salesOrder: { findMany: jest.fn().mockResolvedValue([order(1n, first), order(2n, second)]) },
    };
    await expect(assertFirstOrderForReceipt(db as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow('older Sales Order SO-1');
    db.deliveryReceipt.findMany.mockResolvedValueOnce([
      { salesOrderId: 1n, formValues: { lineEntries: [{ sourceSalesOrderEntryId: '10', itemCode: 'A', uom: 'PC', quantity: '1' }] } },
    ]);
    await expect(assertFirstOrderForReceipt(db as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
  });

  it('holds a newer DR until the older posted DR is invoiced', async () => {
    const receipt = (id: bigint, postedAt: Date) => ({
      id,
      postedAt,
      updatedAt: postedAt,
      branchUnitId: 2,
      transactionNo: `DR-${id}`,
      customerName: 'Acme',
      formValues: { lineEntries: [{ id: `line-${id}`, itemCode: 'A', uom: 'PC', quantity: '1' }] },
    });
    const db = {
      salesInvoice: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ branchUnitId: 2, formValues: { drNo: 'DR-2', lineItems: [{ refNo: 'DR-2', itemCode: 'A', uom: 'PC', quantity: '1' }] } }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      deliveryReceipt: { findMany: jest.fn().mockResolvedValue([receipt(1n, first), receipt(2n, second)]) },
    };
    await expect(assertFirstReceiptForInvoice(db as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow('older Delivery Receipt DR-1');
    db.salesInvoice.findMany.mockResolvedValueOnce([
      { formValues: { lineItems: [{ refNo: 'DR-1', sourceDeliveryReceiptLineId: 'line-1', itemCode: 'A', uom: 'PC', quantity: '1' }] } },
    ]);
    await expect(assertFirstReceiptForInvoice(db as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
  });

  it('holds a newer SI until the older approved SI is collected', async () => {
    const invoice = (id: bigint, approvedAt: Date) => ({
      id,
      approvedAt,
      updatedAt: approvedAt,
      branchUnitId: 2,
      transactionNo: `SI-${id}`,
      customerName: 'Acme',
      grossAmount: new Prisma.Decimal(100),
      formValues: {},
    });
    const db = {
      collectionReceipt: {
        findFirst: jest.fn().mockResolvedValue({ branchUnitId: 2, details: [{ referenceNo: 'SI-2', grossAmount: new Prisma.Decimal(100) }] }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      salesInvoice: { findMany: jest.fn().mockResolvedValue([invoice(1n, first), invoice(2n, second)]) },
    };
    await expect(assertFirstInvoiceForCollection(db as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow('older Sales Invoice SI-1');
    db.collectionReceipt.findMany.mockResolvedValueOnce([{ details: [{ referenceNo: 'SI-1', grossAmount: new Prisma.Decimal(100) }] }]);
    await expect(assertFirstInvoiceForCollection(db as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
  });
});
