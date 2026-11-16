import { Prisma } from '#gr8neo/prisma/books';
import { assertReceiptStockAvailable, getWarehouseStockSnapshot } from './warehouse-stock-balance';

describe('warehouse stock from posted Delivery Receipts', () => {
  const warehouse = { id: 2n, code: 'WH-2', name: 'Main Warehouse' };
  const item = {
    id: 7n,
    code: 'ITM-7',
    name: 'Monitor',
    category: { name: 'Electronics' },
    unitOfMeasurement: { symbol: 'PC' },
    pricing: { cost: new Prisma.Decimal(100) },
  };
  const opening = { id: 11n, warehouseId: 2n, itemId: 7n, quantity: new Prisma.Decimal(10) };
  const posted = {
    id: 21n,
    transactionNo: 'DR-21',
    deliveryDate: new Date('2026-11-13'),
    warehouseId: 2n,
    formValues: { lineEntries: [{ itemId: '7', itemCode: 'ITM-7', uom: 'PC', warehouse: 'Main Warehouse', quantity: '3' }] },
  };

  function createDb(requestedQuantity = '4', openingExists = true, orderQuantity?: number) {
    const findReceipts = jest.fn().mockResolvedValue([posted]);
    const db = {
      warehouse: { findMany: jest.fn().mockResolvedValue([warehouse]) },
      itemBasicInfo: { findMany: jest.fn().mockResolvedValue([item]) },
      warehouseStockOpening: {
        findMany: jest.fn().mockResolvedValue(openingExists ? [opening] : []),
        findUnique: jest.fn().mockResolvedValue(openingExists ? { id: 11n } : null),
      },
      deliveryReceipt: {
        findMany: findReceipts,
        findFirst: jest.fn().mockResolvedValue({
          ...posted,
          id: 22n,
          salesOrderId: orderQuantity === undefined ? null : 31n,
          formValues: { lineEntries: [{ itemId: '7', itemCode: 'ITM-7', uom: 'PC', warehouse: 'Main Warehouse', quantity: requestedQuantity }] },
        }),
      },
      salesOrder: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ entries: [{ id: 51n, itemId: '7', itemCode: 'ITM-7', uom: 'PC', quantity: new Prisma.Decimal(orderQuantity ?? 10) }] }),
      },
      $queryRaw: jest.fn().mockResolvedValue([{ id: 11n }]),
    };
    return { db: db as unknown as Prisma.TransactionClient, findReceipts };
  }

  it('subtracts only posted receipts from opening stock', async () => {
    const { db, findReceipts } = createDb();
    const snapshot = await getWarehouseStockSnapshot(db, 12);
    expect(snapshot.stocks).toEqual([expect.objectContaining({ openingQuantity: 10, deliveredQuantity: 3, onHand: 7 })]);
    expect(snapshot.movements).toEqual([expect.objectContaining({ referenceNumber: 'DR-21', quantityOut: 3 })]);
    expect(findReceipts).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 12, deletedAt: null, status: 'Posted' } }));
    findReceipts.mockResolvedValueOnce([]);
    const cancelledSnapshot = await getWarehouseStockSnapshot(db, 12);
    expect(cancelledSnapshot.stocks[0]?.onHand).toBe(10);
  });

  it('allows a delivery within available stock and rejects an excess', async () => {
    const available = createDb('7');
    await expect(assertReceiptStockAvailable(available.db, 12, 22n)).resolves.toBeUndefined();
    const excess = createDb('8');
    await expect(assertReceiptStockAvailable(excess.db, 12, 22n)).rejects.toThrow('Insufficient stock');
    expect(excess.db.$queryRaw).toHaveBeenCalled();
  });

  it('requires an opening balance for every delivered item and warehouse', async () => {
    const { db } = createDb('1', false);
    await expect(assertReceiptStockAvailable(db, 12, 22n)).rejects.toThrow('Set opening stock');
  });

  it('rejects a delivery above its Sales Order line even when stock is available', async () => {
    const { db } = createDb('5', true, 4);
    await expect(assertReceiptStockAvailable(db, 12, 22n)).rejects.toThrow('Delivery quantity cannot exceed');
  });

  it('counts only posted quantities from earlier receipts against the same Sales Order line', async () => {
    const withinBalance = createDb('1', true, 4);
    await expect(assertReceiptStockAvailable(withinBalance.db, 12, 22n)).resolves.toBeUndefined();
    const aboveBalance = createDb('2', true, 4);
    await expect(assertReceiptStockAvailable(aboveBalance.db, 12, 22n)).rejects.toThrow('Delivery quantity cannot exceed');
  });
});
