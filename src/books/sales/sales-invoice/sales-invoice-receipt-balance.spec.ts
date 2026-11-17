import { Prisma } from '#gr8neo/prisma/books';
import { assertSalesInvoiceReceiptBalance } from './sales-invoice-receipt-balance';

describe('Sales Invoice copy from Delivery Receipt balance', () => {
  const receiptLines = ['A', 'B', 'C'].map((itemCode) => ({ id: itemCode, itemCode, uom: 'PC', quantity: '1' }));
  const priorInvoice = {
    formValues: {
      drNo: 'DR-1',
      lineItems: receiptLines
        .slice(0, 2)
        .map((line) => ({ refNo: 'DR-1', sourceDeliveryReceiptLineId: line.id, itemCode: line.itemCode, uom: 'PC', quantity: '1' })),
    },
  };
  const createDb = (itemCode: string) => ({
    salesInvoice: {
      findFirst: jest.fn().mockResolvedValue({
        branchUnitId: 2,
        formValues: {
          drNo: 'DR-1',
          lineItems: [{ refNo: 'DR-1', sourceDeliveryReceiptLineId: itemCode, itemCode, uom: 'PC', quantity: '1' }],
        },
      }),
      findMany: jest.fn().mockResolvedValue([priorInvoice]),
    },
    deliveryReceipt: { findMany: jest.fn().mockResolvedValue([{ id: 5n, transactionNo: 'DR-1', formValues: { lineEntries: receiptLines } }]) },
    $queryRaw: jest.fn().mockResolvedValue([{ id: 5n }]),
  });

  it('offers the removed third line and rejects an already invoiced line', async () => {
    const remaining = createDb('C');
    await expect(assertSalesInvoiceReceiptBalance(remaining as unknown as Prisma.TransactionClient, 1, 9n)).resolves.toBeUndefined();
    const duplicate = createDb('B');
    await expect(assertSalesInvoiceReceiptBalance(duplicate as unknown as Prisma.TransactionClient, 1, 9n)).rejects.toThrow(
      'remaining Delivery Receipt quantity',
    );
  });

  it('uses a stable position reference for legacy receipt lines without IDs', async () => {
    const db = createDb('legacy-dr-line-2');
    db.salesInvoice.findFirst.mockResolvedValueOnce({
      branchUnitId: 2,
      formValues: {
        drNo: 'DR-1',
        lineItems: [{ refNo: 'DR-1', sourceDeliveryReceiptLineId: 'legacy-dr-line-2', itemCode: 'C', uom: 'PC', quantity: '1' }],
      },
    });
    db.salesInvoice.findMany.mockResolvedValueOnce([
      {
        formValues: {
          drNo: 'DR-1',
          lineItems: [
            { refNo: 'DR-1', itemCode: 'A', uom: 'PC', quantity: '1' },
            { refNo: 'DR-1', itemCode: 'B', uom: 'PC', quantity: '1' },
          ],
        },
      },
    ]);
    db.deliveryReceipt.findMany.mockResolvedValueOnce([
      {
        id: 5n,
        transactionNo: 'DR-1',
        formValues: {
          lineEntries: receiptLines.map(({ itemCode, uom, quantity }) => ({ itemCode, uom, quantity })),
        },
      },
    ]);
    await expect(assertSalesInvoiceReceiptBalance(db as unknown as Prisma.TransactionClient, 1, 9n)).resolves.toBeUndefined();
  });
});
