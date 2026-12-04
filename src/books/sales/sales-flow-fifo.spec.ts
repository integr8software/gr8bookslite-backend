import { Prisma } from '#gr8neo/prisma/books';
import { assertFirstQuotationForOrder, assertFirstOrderForReceipt, assertFirstReceiptForInvoice, assertFirstInvoiceForCollection } from './sales-flow-fifo';

// FIFO order uses the document date, then the record id.
const first = new Date('2026-11-01T00:00:00Z');
const second = new Date('2026-11-02T00:00:00Z');

describe('FIFO across the sales copy flow', () => {
  it('holds a newer SQ until the older approved SQ is allocated', async () => {
    const quote = (id: bigint, quotationDate: Date) => ({
      id,
      quotationDate,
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
      quotationDate: id === 1n ? first : second,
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
    const order = (id: bigint, orderDate: Date) => ({
      id,
      orderDate,
      branchUnitId: 2,
      transactionNo: `SO-${id}`,
      customerName: 'Acme',
      entries: [{ id: id * 10n, quantity: new Prisma.Decimal(1), itemCode: 'A', uom: 'PC' }],
    });
    const db = {
      deliveryReceipt: {
        findFirst: jest.fn().mockResolvedValue({ salesOrderId: 2n, branchUnitId: 2, formValues: {}, salesOrderLinks: [{ salesOrderId: 2n }] }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      salesOrder: { findMany: jest.fn().mockResolvedValue([order(1n, first), order(2n, second)]) },
    };
    await expect(assertFirstOrderForReceipt(db as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow('older Sales Order SO-1');
    db.deliveryReceipt.findMany.mockResolvedValueOnce([
      {
        salesOrderId: 1n,
        salesOrderLinks: [{ salesOrderId: 1n }],
        formValues: { lineEntries: [{ sourceSalesOrderEntryId: '10', itemCode: 'A', uom: 'PC', quantity: '1' }] },
      },
    ]);
    await expect(assertFirstOrderForReceipt(db as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
  });

  it('lets one DR carry the older and newer SO together, and counts multi-SO DR lines per SO', async () => {
    const order = (id: bigint, orderDate: Date) => ({
      id,
      orderDate,
      branchUnitId: 2,
      transactionNo: `SO-${id}`,
      customerName: 'Acme',
      entries: [{ id: id * 10n, quantity: new Prisma.Decimal(1), itemCode: 'A', uom: 'PC' }],
    });
    const third = new Date('2026-11-03T00:00:00Z');
    const db = {
      deliveryReceipt: {
        // This DR delivers SO-1 (older) and SO-2 (newest on the DR).
        findFirst: jest.fn().mockResolvedValue({
          salesOrderId: 2n,
          branchUnitId: 2,
          formValues: { lineEntries: [{ sourceSalesOrderId: '1' }, { sourceSalesOrderId: '2' }] },
          salesOrderLinks: [{ salesOrderId: 1n }, { salesOrderId: 2n }],
        }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      salesOrder: { findMany: jest.fn().mockResolvedValue([order(1n, first), order(2n, second), order(3n, third)]) },
    };
    await expect(assertFirstOrderForReceipt(db as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();

    // A DR for SO-3 is held until SO-1 is delivered; a posted multi-SO DR line for SO-2 does not count for SO-1.
    db.deliveryReceipt.findFirst.mockResolvedValue({ salesOrderId: 3n, branchUnitId: 2, formValues: {}, salesOrderLinks: [{ salesOrderId: 3n }] });
    const multiSoReceipt = (soOneQty: string) => ({
      salesOrderId: 2n,
      salesOrderLinks: [{ salesOrderId: 1n }, { salesOrderId: 2n }],
      formValues: {
        lineEntries: [
          { sourceSalesOrderId: '1', sourceSalesOrderEntryId: '10', itemCode: 'A', uom: 'PC', quantity: soOneQty },
          { sourceSalesOrderId: '2', sourceSalesOrderEntryId: '20', itemCode: 'A', uom: 'PC', quantity: '1' },
        ],
      },
    });
    db.deliveryReceipt.findMany.mockResolvedValueOnce([multiSoReceipt('0')]);
    await expect(assertFirstOrderForReceipt(db as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow('older Sales Order SO-1');
    db.deliveryReceipt.findMany.mockResolvedValueOnce([multiSoReceipt('1')]);
    await expect(assertFirstOrderForReceipt(db as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
  });

  it('holds a newer DR until the older posted DR is invoiced', async () => {
    const receipt = (id: bigint, documentDate: Date, postedAt: Date = documentDate) => ({
      id,
      documentDate,
      postedAt,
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
    const invoice = (id: bigint, invoiceDate: Date) => ({
      id,
      invoiceDate,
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

  describe('DR order for a Sales Invoice', () => {
    const receipt = (id: bigint, documentDate: Date, postedAt: Date) => ({
      id,
      documentDate,
      postedAt,
      branchUnitId: 2,
      transactionNo: `DR-${id}`,
      customerName: 'Acme',
      formValues: { lineEntries: [{ id: `line-${id}`, itemCode: 'A', uom: 'PC', quantity: '1' }] },
    });
    const invoiceFor = (drNo: string) => ({
      salesInvoice: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ branchUnitId: 2, formValues: { drNo, lineItems: [{ refNo: drNo, itemCode: 'A', uom: 'PC', quantity: '1' }] } }),
        findMany: jest.fn().mockResolvedValue([]),
      },
    });

    it('keeps an edited and re-posted DR older than a DR with a later document date', async () => {
      // DR-1 was re-posted after DR-2 (later postedAt) but its document date is earlier.
      const db = {
        ...invoiceFor('DR-2'),
        deliveryReceipt: { findMany: jest.fn().mockResolvedValue([receipt(1n, first, new Date('2026-11-05T00:00:00Z')), receipt(2n, second, second)]) },
      };
      await expect(assertFirstReceiptForInvoice(db as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow('older Delivery Receipt DR-1');
    });

    it('treats the lower id as older when the document dates match', async () => {
      const db = { ...invoiceFor('DR-1'), deliveryReceipt: { findMany: jest.fn().mockResolvedValue([receipt(1n, first, second), receipt(2n, first, first)]) } };
      await expect(assertFirstReceiptForInvoice(db as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
      db.salesInvoice.findFirst.mockResolvedValue({
        branchUnitId: 2,
        formValues: { drNo: 'DR-2', lineItems: [{ refNo: 'DR-2', itemCode: 'A', uom: 'PC', quantity: '1' }] },
      });
      await expect(assertFirstReceiptForInvoice(db as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow('older Delivery Receipt DR-1');
    });

    it('orders same-date DRs by official DR number, not by id', async () => {
      // id 5 holds DR-0002 and id 6 holds DR-0001 (numbers follow the SO, not creation order).
      const numbered = (id: bigint, transactionNo: string) => ({ ...receipt(id, first, first), transactionNo, temporaryId: null });
      const db = {
        ...invoiceFor('DR-0001'),
        deliveryReceipt: { findMany: jest.fn().mockResolvedValue([numbered(5n, 'DR-0002'), numbered(6n, 'DR-0001')]) },
      };
      await expect(assertFirstReceiptForInvoice(db as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
      db.salesInvoice.findFirst.mockResolvedValue({
        branchUnitId: 2,
        formValues: { drNo: 'DR-0002', lineItems: [{ refNo: 'DR-0002', itemCode: 'A', uom: 'PC', quantity: '1' }] },
      });
      await expect(assertFirstReceiptForInvoice(db as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow('older Delivery Receipt DR-0001');
    });
  });

  describe('SI order for a Collection Receipt', () => {
    const invoice = (id: bigint, transactionNo: string, invoiceDate: Date = first) => ({
      id,
      invoiceDate,
      branchUnitId: 2,
      transactionNo,
      customerName: 'Acme',
      grossAmount: new Prisma.Decimal(100),
      formValues: {},
    });
    const collecting = (invoices: ReturnType<typeof invoice>[], referenceNo: string) => ({
      collectionReceipt: {
        findFirst: jest.fn().mockResolvedValue({ branchUnitId: 2, details: [{ referenceNo, grossAmount: new Prisma.Decimal(100) }] }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      salesInvoice: { findMany: jest.fn().mockResolvedValue(invoices) },
    });

    it('orders same-date SIs by SI number: B posted first (SI-0001) is older than A (SI-0002) despite a higher id', async () => {
      // Draft A (id 10) and draft B (id 11) share the invoice date. B was posted first and got SI-0001.
      const invoices = [invoice(10n, 'SI-0002'), invoice(11n, 'SI-0001')];
      await expect(assertFirstInvoiceForCollection(collecting(invoices, 'SI-0001') as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
      await expect(assertFirstInvoiceForCollection(collecting(invoices, 'SI-0002') as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow(
        'Complete older Sales Invoice SI-0001 before posting this Collection Receipt (FIFO).',
      );
    });

    it('compares SI numbers naturally (SI-0010 after SI-0009, SI-10 after SI-9)', async () => {
      const padded = [invoice(1n, 'SI-0010'), invoice(2n, 'SI-0009')];
      await expect(assertFirstInvoiceForCollection(collecting(padded, 'SI-0010') as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow(
        'older Sales Invoice SI-0009',
      );
      const unpadded = [invoice(1n, 'SI-10'), invoice(2n, 'SI-9')];
      await expect(assertFirstInvoiceForCollection(collecting(unpadded, 'SI-9') as unknown as Prisma.TransactionClient, 1, 8n)).resolves.toBeUndefined();
      await expect(assertFirstInvoiceForCollection(collecting(unpadded, 'SI-10') as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow(
        'older Sales Invoice SI-9',
      );
    });

    it('still orders by invoice date before the number', async () => {
      const invoices = [invoice(1n, 'SI-0001', second), invoice(2n, 'SI-0002', first)];
      await expect(assertFirstInvoiceForCollection(collecting(invoices, 'SI-0001') as unknown as Prisma.TransactionClient, 1, 8n)).rejects.toThrow(
        'older Sales Invoice SI-0002',
      );
    });
  });
});
