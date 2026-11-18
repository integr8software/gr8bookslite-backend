import { CollectionReceiptStatus, Prisma } from '#gr8neo/prisma/books';
import { assertCollectionReceiptInvoiceBalance } from './collection-receipt-invoice-balance';

describe('Collection Receipt Sales Invoice balance', () => {
  const createDb = (currentAmount: number) => ({
    collectionReceipt: {
      findFirst: jest.fn().mockResolvedValue({
        branchUnitId: 2,
        details: [{ referenceNo: 'SI-1', grossAmount: new Prisma.Decimal(currentAmount) }],
      }),
      findMany: jest.fn().mockResolvedValue([{ details: [{ referenceNo: 'SI-1', grossAmount: new Prisma.Decimal(60) }] }]),
    },
    salesInvoice: {
      findMany: jest.fn().mockResolvedValue([{ id: 8n, transactionNo: 'SI-1', formValues: {}, grossAmount: new Prisma.Decimal(100) }]),
    },
    $queryRaw: jest.fn().mockResolvedValue([{ id: 8n }]),
  });

  it('allows the unpaid amount and rejects an excess collection', async () => {
    const remaining = createDb(40);
    await expect(assertCollectionReceiptInvoiceBalance(remaining as unknown as Prisma.TransactionClient, 1, 9n)).resolves.toBeUndefined();
    expect(remaining.collectionReceipt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: CollectionReceiptStatus.POSTED }),
      }),
    );
    const excess = createDb(41);
    await expect(assertCollectionReceiptInvoiceBalance(excess as unknown as Prisma.TransactionClient, 1, 9n)).rejects.toThrow('unpaid balance');
  });
});
