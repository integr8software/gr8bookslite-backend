import { Prisma } from '#gr8neo/prisma/books';
import { allocateDeliveryReceiptStock, releaseDeliveryReceiptStock } from './inventory-stock';

describe('Delivery Receipt stock FIFO', () => {
  it('consumes the oldest batch first and restores allocations on reversal', async () => {
    const older = { id: 1n, quantityRemaining: new Prisma.Decimal(3) };
    const newer = { id: 2n, quantityRemaining: new Prisma.Decimal(5) };
    const allocations: Array<{ stockBatchId: bigint; quantity: Prisma.Decimal }> = [];
    const tx = {
      inventoryStockBatch: {
        findMany: jest.fn().mockResolvedValue([older, newer]),
        update: jest.fn().mockResolvedValue({}),
      },
      inventoryStockAllocation: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockImplementation(() => Promise.resolve(allocations.map((allocation, index) => ({ id: BigInt(index + 1), ...allocation })))),
        create: jest.fn().mockImplementation(({ data }) => {
          allocations.push(data);
          return Promise.resolve(data);
        }),
        deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    } as unknown as Prisma.TransactionClient;

    await allocateDeliveryReceiptStock(tx, 7, 10n, { lineEntries: [{ id: 'line-1', itemCode: 'ITEM-1', warehouse: 'Main', quantity: '4' }] });
    expect(allocations.map((allocation) => [allocation.stockBatchId, allocation.quantity.toString()])).toEqual([
      [1n, '3'],
      [2n, '1'],
    ]);
    await releaseDeliveryReceiptStock(tx, 7, 10n);
    expect(tx.inventoryStockBatch.update).toHaveBeenCalledTimes(4);
    expect(tx.inventoryStockAllocation.deleteMany).toHaveBeenCalledWith({ where: { companyId: 7, deliveryReceiptId: 10n } });
  });

  it('rejects delivery when available stock is short', async () => {
    const tx = {
      inventoryStockBatch: {
        findMany: jest.fn().mockResolvedValue([{ id: 1n, quantityRemaining: new Prisma.Decimal(2) }]),
        update: jest.fn().mockResolvedValue({}),
      },
      inventoryStockAllocation: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
    } as unknown as Prisma.TransactionClient;
    await expect(
      allocateDeliveryReceiptStock(tx, 7, 10n, { lineEntries: [{ id: 'line-1', itemCode: 'ITEM-1', warehouse: 'Main', quantity: '3' }] }),
    ).rejects.toThrow('Insufficient stock');
  });
});
