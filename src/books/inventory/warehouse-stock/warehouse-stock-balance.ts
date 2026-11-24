import { Prisma } from '#gr8neo/prisma/books';

type StockClient = Prisma.TransactionClient;

export type WarehouseStockMovement = {
  id: string;
  warehouseId: string;
  itemId: string;
  date: string;
  referenceNumber: string;
  quantityOut: number;
  quantityOutExact: string;
  balance: number;
};

/**
 * Warehouse stock for the current release = opening stock only.
 *
 * Business decision (2026-11-20, "Accounting-Only DR"): warehouse and inventory controls are excluded
 * from the Delivery Receipt for the current release. Posted DRs do not deduct stock and DR approval has
 * no opening-stock or available-stock check. `deliveredQuantity` and `movements` stay in the response
 * shape (always 0 / empty) so the Warehouse Inventory Stock screen keeps working.
 * See docs/modules/inventory/stock-deduction-source.md.
 */
export async function getWarehouseStockSnapshot(db: StockClient, companyId: number) {
  const [warehouses, items, openings] = await Promise.all([
    db.warehouse.findMany({ where: { companyId, deletedAt: null }, select: { id: true, code: true, name: true } }),
    db.itemBasicInfo.findMany({
      where: { companyId, deletedAt: null },
      select: {
        id: true,
        code: true,
        name: true,
        itemType: true,
        status: true,
        category: { select: { name: true } },
        unitOfMeasurement: { select: { symbol: true } },
        pricing: { select: { cost: true } },
      },
    }),
    db.warehouseStockOpening.findMany({ where: { companyId }, select: { id: true, warehouseId: true, itemId: true, quantity: true } }),
  ]);
  const movements: WarehouseStockMovement[] = [];
  const stocks = openings.flatMap((opening) => {
    const warehouse = warehouses.find((candidate) => candidate.id === opening.warehouseId);
    const item = items.find((candidate) => candidate.id === opening.itemId);
    if (!warehouse || !item) return [];
    return [
      {
        id: opening.id.toString(),
        warehouseId: warehouse.id.toString(),
        warehouseCode: warehouse.code,
        warehouseName: warehouse.name,
        itemId: item.id.toString(),
        itemCode: item.code,
        itemName: item.name,
        category: item.category.name,
        uom: item.unitOfMeasurement.symbol,
        unitCost: Number(item.pricing?.cost ?? 0),
        openingQuantity: Number(opening.quantity),
        deliveredQuantity: 0,
        onHand: Number(opening.quantity),
        onHandExact: opening.quantity.toFixed(6),
      },
    ];
  });
  return {
    stocks,
    movements,
    itemOptions: items
      .filter((item) => item.status === 'ACTIVE' && (!item.itemType || item.itemType === 'Goods'))
      .map((item) => ({ id: item.id.toString(), code: item.code, name: item.name })),
  };
}
