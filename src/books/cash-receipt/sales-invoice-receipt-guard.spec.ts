import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { assertSalesInvoiceReceiptCollection } from './sales-invoice-receipt-guard';
import { findSalesInvoiceOtherReceiptCollections } from './sales-invoice-other-receipts';

type Detail = { referenceNo: string | null; grossAmount: Prisma.Decimal };
const decimal = (value: number) => new Prisma.Decimal(value);
const invoice = (overrides: Record<string, unknown> = {}) => ({
  id: 40n,
  transactionNo: 'SI000001',
  status: 'Posted',
  grossAmount: decimal(12000),
  formValues: { accountEntries: [{ id: 'accounts-receivable', accountCode: '1010201000', accountTitle: 'Accounts Receivable - Trade', debit: '11,200.00' }] },
  ...overrides,
});

function createDb(options: { invoices?: unknown[]; collection?: Detail[][]; official?: Detail[][]; acknowledgement?: Detail[][]; provisional?: Detail[][] }) {
  const receipts = (list: Detail[][] = []) => jest.fn().mockResolvedValue(list.map((details) => ({ details })));
  return {
    salesInvoice: { findMany: jest.fn().mockResolvedValue(options.invoices ?? []) },
    collectionReceipt: { findMany: receipts(options.collection) },
    officialReceipt: { findMany: receipts(options.official) },
    acknowledgementReceipt: { findMany: receipts(options.acknowledgement) },
    provisionalReceipt: { findMany: receipts(options.provisional) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
}

const input = (details: Array<{ referenceNo?: string | null; grossAmount: number; cwtPercent?: number }>) => ({
  companyId: 1,
  branchUnitId: 7,
  kind: 'OR' as const,
  receiptId: 3n,
  details: details.map((detail) => ({ ...detail, grossAmount: decimal(detail.grossAmount) })),
});

describe('findSalesInvoiceOtherReceiptCollections', () => {
  it('sums OR, AR and PR lines per invoice and leaves out the receipt being saved', async () => {
    const db = createDb({
      official: [
        [
          { referenceNo: 'SI000001', grossAmount: decimal(1000) },
          { referenceNo: 'CA-1', grossAmount: decimal(50) },
        ],
      ],
      acknowledgement: [[{ referenceNo: 'SI000001', grossAmount: decimal(200.25) }]],
      provisional: [[{ referenceNo: 'SI000001', grossAmount: decimal(300.1) }]],
    });

    const collected = await findSalesInvoiceOtherReceiptCollections(db as never, 1, 7, ['SI000001'], { kind: 'AR', id: 9n });

    expect(collected.get('SI000001')).toBe(1500.35);
    expect(collected.has('CA-1')).toBe(false);
    expect(db.acknowledgementReceipt.findMany.mock.calls[0][0].where).toMatchObject({ id: { not: 9n } });
    expect(db.officialReceipt.findMany.mock.calls[0][0].where).not.toHaveProperty('id');
  });
});

describe('assertSalesInvoiceReceiptCollection', () => {
  it('ignores references that are not Sales Invoices', async () => {
    const db = createDb({});
    await expect(assertSalesInvoiceReceiptCollection(db as never, input([{ referenceNo: 'CA-1', grossAmount: 100 }]))).resolves.toBeUndefined();
    expect(db.collectionReceipt.findMany).not.toHaveBeenCalled();
  });

  it('rejects an invoice that is not approved or posted', async () => {
    const db = createDb({ invoices: [invoice({ status: 'Draft' })] });
    await expect(assertSalesInvoiceReceiptCollection(db as never, input([{ referenceNo: 'SI000001', grossAmount: 100 }]))).rejects.toThrow(
      new BadRequestException('Post Sales Invoice SI000001 before collecting it with this Official Receipt.'),
    );
  });

  it('shares the receivable with posted Collection Receipts and other open receipts', async () => {
    const db = createDb({
      invoices: [invoice()],
      collection: [[{ referenceNo: 'SI000001', grossAmount: decimal(6000) }]],
      provisional: [[{ referenceNo: 'SI000001', grossAmount: decimal(2000) }]],
    });
    await expect(assertSalesInvoiceReceiptCollection(db as never, input([{ referenceNo: 'SI000001', grossAmount: 3200 }]))).resolves.toBeUndefined();
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    await expect(assertSalesInvoiceReceiptCollection(db as never, input([{ referenceNo: 'SI000001', grossAmount: 3200.01 }]))).rejects.toThrow(
      new BadRequestException('Official Receipt exceeds the unpaid balance of Sales Invoice SI000001.'),
    );
  });

  it('rejects withholding CWT that the invoice already deducted', async () => {
    const db = createDb({ invoices: [invoice({ formValues: { ewtAmount: '200.00' } })] });
    await expect(assertSalesInvoiceReceiptCollection(db as never, input([{ referenceNo: 'SI000001', grossAmount: 100, cwtPercent: 2 }]))).rejects.toThrow(
      'CWT is already recorded on Sales Invoice SI000001',
    );
  });
});
