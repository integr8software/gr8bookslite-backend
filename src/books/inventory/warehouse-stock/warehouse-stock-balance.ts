import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';

type StockClient = Prisma.TransactionClient;
type StockItem = {
  id: bigint;
  code: string;
  name: string;
  itemType: string | null;
  category: { name: string };
  unitOfMeasurement: { symbol: string };
  pricing: { cost: Prisma.Decimal } | null;
};
type StockWarehouse = { id: bigint; code: string; name: string };
type StockReceipt = { id: bigint; transactionNo: string; deliveryDate: Date; warehouseId: bigint | null; formValues: Prisma.JsonValue };

export type StockLine = { itemId: bigint; warehouseId: bigint; quantity: Prisma.Decimal };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function stockKey(warehouseId: bigint, itemId: bigint) {
  return `${warehouseId.toString()}:${itemId.toString()}`;
}

export function resolveStockLines(receipt: StockReceipt, items: StockItem[], warehouses: StockWarehouse[], strict: boolean): StockLine[] {
  const values = receipt.formValues;
  const lines = isRecord(values) && Array.isArray(values.lineEntries) ? values.lineEntries : [];
  const resolved: StockLine[] = [];
  let hasPositiveLine = false;
  for (const line of lines) {
    if (!isRecord(line)) continue;
    const quantityText = text(line.quantity).replace(/,/g, '') || (typeof line.quantity === 'number' ? String(line.quantity) : '');
    if (!quantityText && !text(line.itemId) && !text(line.itemCode)) continue;
    if (!/^\d{1,12}(\.\d{1,6})?$/.test(quantityText)) {
      if (strict) throw new BadRequestException('Delivery quantities must be valid positive numbers with up to six decimal places.');
      continue;
    }
    const quantity = new Prisma.Decimal(quantityText || 0);
    if (!quantity.gt(0)) continue;
    hasPositiveLine = true;
    const rawItemId = text(line.itemId);
    const item = items.find((candidate) => candidate.id.toString() === rawItemId) ?? items.find((candidate) => candidate.code === text(line.itemCode));
    const warehouseName = text(line.warehouse) || text(values && isRecord(values) ? values.branch : null);
    const warehouse = warehouseName
      ? warehouses.find((candidate) => candidate.name === warehouseName || candidate.code === warehouseName)
      : warehouses.find((candidate) => candidate.id === receipt.warehouseId);
    if (!item) {
      if (strict) throw new BadRequestException('Each delivered item needs a valid item and warehouse before approval.');
      continue;
    }
    if (item.itemType && item.itemType !== 'Goods') continue;
    if (!warehouse) {
      if (strict) throw new BadRequestException('Each delivered item needs a valid item and warehouse before approval.');
      continue;
    }
    if (strict && ((text(line.itemCode) && text(line.itemCode) !== item.code) || (text(line.uom) && text(line.uom) !== item.unitOfMeasurement.symbol))) {
      throw new BadRequestException('Delivered item code and UOM must match the item master before approval.');
    }
    resolved.push({ itemId: item.id, warehouseId: warehouse.id, quantity });
  }
  if (strict && !hasPositiveLine) throw new BadRequestException('Enter at least one item quantity before approving the Delivery Receipt.');
  return resolved;
}

export async function getWarehouseStockSnapshot(db: StockClient, companyId: number) {
  const [warehouses, items, openings, receipts] = await Promise.all([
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
    db.deliveryReceipt.findMany({
      where: { companyId, deletedAt: null, status: 'Posted' },
      select: { id: true, transactionNo: true, deliveryDate: true, warehouseId: true, formValues: true },
      orderBy: [{ deliveryDate: 'asc' }, { id: 'asc' }],
    }),
  ]);
  const delivered = new Map<string, Prisma.Decimal>();
  const openingByKey = new Map(openings.map((opening) => [stockKey(opening.warehouseId, opening.itemId), opening.quantity]));
  const movements: Array<{
    id: string;
    warehouseId: string;
    itemId: string;
    date: string;
    referenceNumber: string;
    quantityOut: number;
    quantityOutExact: string;
    balance: number;
  }> = [];
  for (const receipt of receipts) {
    for (const line of resolveStockLines(receipt, items, warehouses, false)) {
      const key = stockKey(line.warehouseId, line.itemId);
      delivered.set(key, (delivered.get(key) ?? new Prisma.Decimal(0)).plus(line.quantity));
      movements.push({
        id: `${receipt.id.toString()}:${movements.length}`,
        warehouseId: line.warehouseId.toString(),
        itemId: line.itemId.toString(),
        date: receipt.deliveryDate.toISOString().slice(0, 10),
        referenceNumber: receipt.transactionNo,
        quantityOut: Number(line.quantity),
        quantityOutExact: line.quantity.toFixed(6),
        balance: Number((openingByKey.get(key) ?? new Prisma.Decimal(0)).minus(delivered.get(key) ?? 0)),
      });
    }
  }
  const stocks = openings.flatMap((opening) => {
    const warehouse = warehouses.find((candidate) => candidate.id === opening.warehouseId);
    const item = items.find((candidate) => candidate.id === opening.itemId);
    if (!warehouse || !item) return [];
    const outgoing = delivered.get(stockKey(opening.warehouseId, opening.itemId)) ?? new Prisma.Decimal(0);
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
        deliveredQuantity: Number(outgoing),
        onHand: Number(opening.quantity.minus(outgoing)),
        onHandExact: opening.quantity.minus(outgoing).toFixed(6),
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

export async function assertReceiptStockAvailable(db: StockClient, companyId: number, receiptId: bigint) {
  const receipt = await db.deliveryReceipt.findFirst({
    where: { id: receiptId, companyId, deletedAt: null },
    select: { id: true, transactionNo: true, deliveryDate: true, warehouseId: true, salesOrderId: true, formValues: true },
  });
  if (!receipt) throw new BadRequestException('Delivery Receipt not found.');
  const [warehouses, items] = await Promise.all([
    db.warehouse.findMany({ where: { companyId, deletedAt: null }, select: { id: true, code: true, name: true } }),
    db.itemBasicInfo.findMany({
      where: { companyId, deletedAt: null },
      select: {
        id: true,
        code: true,
        name: true,
        itemType: true,
        category: { select: { name: true } },
        unitOfMeasurement: { select: { symbol: true } },
        pricing: { select: { cost: true } },
      },
    }),
  ]);
  const lines = resolveStockLines(receipt, items, warehouses, true);
  if (receipt.salesOrderId) {
    await db.$queryRaw(Prisma.sql`SELECT "id" FROM "sales_orders" WHERE "id" = ${receipt.salesOrderId} FOR UPDATE`);
    const order = await db.salesOrder.findFirst({
      where: { id: receipt.salesOrderId, companyId, deletedAt: null, status: 'Approved' },
      include: { entries: true },
    });
    if (!order) throw new BadRequestException('The linked Sales Order must be approved before posting.');
    const quantities = new Map<string, Prisma.Decimal>();
    const earlierReceipts = await db.deliveryReceipt.findMany({
      where: { companyId, salesOrderId: receipt.salesOrderId, deletedAt: null, status: 'Posted', id: { not: receiptId } },
      select: { formValues: true },
    });
    const allReceiptLines = earlierReceipts.flatMap((earlier) =>
      isRecord(earlier.formValues) && Array.isArray(earlier.formValues.lineEntries) ? earlier.formValues.lineEntries : [],
    );
    const values = receipt.formValues;
    const rawLines = isRecord(values) && Array.isArray(values.lineEntries) ? values.lineEntries : [];
    for (const rawLine of [...allReceiptLines, ...rawLines]) {
      if (!isRecord(rawLine)) continue;
      const quantity = new Prisma.Decimal(text(rawLine.quantity).replace(/,/g, '') || (typeof rawLine.quantity === 'number' ? rawLine.quantity : 0));
      if (!quantity.gt(0)) continue;
      const sourceId = text(rawLine.sourceSalesOrderEntryId);
      const source = order.entries.find((entry) => entry.id.toString() === sourceId);
      const itemId = text(rawLine.itemId);
      const itemCode = text(rawLine.itemCode);
      const uom = text(rawLine.uom);
      const candidates = order.entries.filter(
        (entry) => (itemId && entry.itemId ? entry.itemId === itemId : itemCode && entry.itemCode === itemCode) && (entry.uom ?? '') === uom,
      );
      const entry = source ?? (candidates.length === 1 ? candidates[0] : null);
      if (!entry) throw new BadRequestException('Every delivered line must match one Sales Order line.');
      if ((itemId && entry.itemId && entry.itemId !== itemId) || (itemCode && entry.itemCode !== itemCode) || (uom && entry.uom !== uom)) {
        throw new BadRequestException('Delivered item identity and UOM must match the Sales Order line.');
      }
      const key = entry.id.toString();
      quantities.set(key, (quantities.get(key) ?? new Prisma.Decimal(0)).plus(quantity));
    }
    for (const entry of order.entries) {
      if ((quantities.get(entry.id.toString()) ?? new Prisma.Decimal(0)).gt(entry.quantity)) {
        throw new BadRequestException('Delivery quantity cannot exceed the linked Sales Order quantity.');
      }
    }
  }
  const requested = new Map<string, Prisma.Decimal>();
  for (const line of lines) {
    const key = stockKey(line.warehouseId, line.itemId);
    requested.set(key, (requested.get(key) ?? new Prisma.Decimal(0)).plus(line.quantity));
  }
  for (const key of [...requested.keys()].sort()) {
    const [warehouseId, itemId] = key.split(':').map(BigInt);
    const opening = await db.warehouseStockOpening.findUnique({
      where: { companyId_warehouseId_itemId: { companyId, warehouseId, itemId } },
      select: { id: true },
    });
    if (!opening) throw new BadRequestException('Set opening stock for every delivered item and warehouse before approval.');
    await db.$queryRaw(Prisma.sql`SELECT "id" FROM "warehouse_stock_openings" WHERE "id" = ${opening.id} FOR UPDATE`);
  }
  const snapshot = await getWarehouseStockSnapshot(db, companyId);
  for (const [key, quantity] of requested) {
    const stock = snapshot.stocks.find((candidate) => `${candidate.warehouseId}:${candidate.itemId}` === key);
    const available = new Prisma.Decimal(stock?.onHandExact ?? 0);
    if (quantity.gt(available))
      throw new BadRequestException(`Insufficient stock for ${stock?.itemName ?? 'the selected item'} in ${stock?.warehouseName ?? 'the selected warehouse'}.`);
  }
}
