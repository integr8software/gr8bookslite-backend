import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';

type StockLine = { id?: unknown; itemCode?: unknown; warehouse?: unknown; quantity?: unknown };

function readLines(values: unknown): StockLine[] {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return [];
  const entries = (values as Record<string, unknown>).lineEntries;
  return Array.isArray(entries) ? entries.filter((entry): entry is StockLine => Boolean(entry && typeof entry === 'object' && !Array.isArray(entry))) : [];
}

function quantity(value: unknown) {
  const raw = (typeof value === 'string' || typeof value === 'number' ? String(value) : '').replaceAll(',', '').trim();
  if (!/^\d+(?:\.\d{1,4})?$/.test(raw)) throw new BadRequestException('Stock quantities must be non-negative numbers with up to four decimal places.');
  return new Prisma.Decimal(raw);
}

export async function allocateDeliveryReceiptStock(tx: Prisma.TransactionClient, companyId: number, deliveryReceiptId: bigint, formValues: unknown) {
  const prior = await tx.inventoryStockAllocation.findFirst({ where: { companyId, deliveryReceiptId } });
  if (prior) return;
  const lines = readLines(formValues);
  if (lines.length === 0) throw new BadRequestException('Delivery Receipt has no stock lines.');
  let deliveredAny = false;
  for (const line of lines) {
    if (!line.itemCode && (line.quantity === '' || line.quantity == null)) continue;
    let remaining = quantity(line.quantity);
    if (remaining.isZero()) continue;
    deliveredAny = true;
    const itemCode = typeof line.itemCode === 'string' ? line.itemCode.trim() : '';
    const warehouse = typeof line.warehouse === 'string' ? line.warehouse.trim() : '';
    const lineId = typeof line.id === 'string' ? line.id.trim() : '';
    if (!itemCode || !warehouse || !lineId) throw new BadRequestException('Every delivered stock line needs an item code, warehouse, and line ID.');
    const batches = await tx.inventoryStockBatch.findMany({
      where: {
        companyId,
        itemCode: { equals: itemCode, mode: 'insensitive' },
        warehouse: { equals: warehouse, mode: 'insensitive' },
        quantityRemaining: { gt: 0 },
      },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
    });
    for (const batch of batches) {
      if (remaining.isZero()) break;
      const taken = Prisma.Decimal.min(remaining, batch.quantityRemaining);
      await tx.inventoryStockBatch.update({ where: { id: batch.id }, data: { quantityRemaining: { decrement: taken } } });
      await tx.inventoryStockAllocation.create({ data: { companyId, deliveryReceiptId, deliveryLineId: lineId, stockBatchId: batch.id, quantity: taken } });
      remaining = remaining.minus(taken);
    }
    if (remaining.greaterThan(0)) throw new BadRequestException(`Insufficient stock for ${itemCode} in ${warehouse}.`);
  }
  if (!deliveredAny) throw new BadRequestException('Delivery Receipt has no positive stock quantity.');
}

export async function releaseDeliveryReceiptStock(tx: Prisma.TransactionClient, companyId: number, deliveryReceiptId: bigint) {
  const allocations = await tx.inventoryStockAllocation.findMany({ where: { companyId, deliveryReceiptId } });
  for (const allocation of allocations) {
    await tx.inventoryStockBatch.update({ where: { id: allocation.stockBatchId }, data: { quantityRemaining: { increment: allocation.quantity } } });
  }
  await tx.inventoryStockAllocation.deleteMany({ where: { companyId, deliveryReceiptId } });
}
