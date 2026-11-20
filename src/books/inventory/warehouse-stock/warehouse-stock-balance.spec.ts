import { Prisma } from '#gr8neo/prisma/books';
import { getWarehouseStockSnapshot } from './warehouse-stock-balance';

// Accounting-Only DR (2026-11-20): warehouse stock = opening stock only. Posted Delivery Receipts do
// not deduct stock this release (docs/modules/inventory/stock-deduction-source.md).
describe('warehouse stock snapshot (opening stock only)', () => {
  const warehouse = { id: 2n, code: 'WH-2', name: 'Main Warehouse' };
  const item = {
    id: 7n,
    code: 'ITM-7',
    name: 'Monitor',
    itemType: 'Goods',
    status: 'ACTIVE',
    category: { name: 'Electronics' },
    unitOfMeasurement: { symbol: 'PC' },
    pricing: { cost: new Prisma.Decimal(100) },
  };
  const opening = { id: 11n, warehouseId: 2n, itemId: 7n, quantity: new Prisma.Decimal(10) };

  function createDb() {
    const findReceipts = jest.fn().mockResolvedValue([]);
    const db = {
      warehouse: { findMany: jest.fn().mockResolvedValue([warehouse]) },
      itemBasicInfo: { findMany: jest.fn().mockResolvedValue([item]) },
      warehouseStockOpening: { findMany: jest.fn().mockResolvedValue([opening]) },
      deliveryReceipt: { findMany: findReceipts },
    };
    return { db: db as unknown as Prisma.TransactionClient, findReceipts };
  }

  it('reports on hand as the opening quantity', async () => {
    const { db } = createDb();
    const snapshot = await getWarehouseStockSnapshot(db, 12);
    expect(snapshot.stocks).toEqual([
      expect.objectContaining({
        warehouseName: 'Main Warehouse',
        itemCode: 'ITM-7',
        openingQuantity: 10,
        deliveredQuantity: 0,
        onHand: 10,
        onHandExact: '10.000000',
      }),
    ]);
    expect(snapshot.movements).toEqual([]);
    expect(snapshot.itemOptions).toEqual([{ id: '7', code: 'ITM-7', name: 'Monitor' }]);
  });

  it('does not read Delivery Receipts, so posting a DR never changes stock', async () => {
    const { db, findReceipts } = createDb();
    await getWarehouseStockSnapshot(db, 12);
    expect(findReceipts).not.toHaveBeenCalled();
  });
});
