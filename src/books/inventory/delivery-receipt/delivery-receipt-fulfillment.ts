import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';

type DeliveryLine = {
  sourceSalesOrderEntryId?: unknown;
  itemCode?: unknown;
  name?: unknown;
  uom?: unknown;
  quantity?: unknown;
};

function readLines(formValues: unknown): DeliveryLine[] {
  if (!formValues || typeof formValues !== 'object' || Array.isArray(formValues)) return [];
  const lines = (formValues as Record<string, unknown>).lineEntries;
  return Array.isArray(lines) ? lines.filter((line): line is DeliveryLine => Boolean(line && typeof line === 'object' && !Array.isArray(line))) : [];
}

function readText(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function findOrderLine(
  line: DeliveryLine,
  orderLines: Array<{ id: bigint; itemCode: string | null; itemName: string; uom: string | null }>,
  usedFallbackIds: Set<bigint>,
) {
  const direct = orderLines.find((orderLine) => orderLine.id.toString() === line.sourceSalesOrderEntryId);
  if (direct) return direct;
  const itemCode = readText(line.itemCode);
  const name = readText(line.name);
  const uom = readText(line.uom);
  if (!itemCode && !name) return undefined;
  const match = orderLines.find(
    (orderLine) =>
      !usedFallbackIds.has(orderLine.id) &&
      ((Boolean(itemCode) && readText(orderLine.itemCode) === itemCode) || (Boolean(name) && readText(orderLine.itemName) === name)) &&
      (!uom || readText(orderLine.uom) === uom),
  );
  if (match) usedFallbackIds.add(match.id);
  return match;
}

function addLineQuantities(
  totals: Map<bigint, Prisma.Decimal>,
  formValues: unknown,
  orderLines: Array<{ id: bigint; itemCode: string | null; itemName: string; uom: string | null }>,
  rejectUnknownLines: boolean,
) {
  const usedFallbackIds = new Set<bigint>();
  for (const line of readLines(formValues)) {
    if (!readText(line.itemCode) && !readText(line.name) && (line.quantity === '' || line.quantity == null)) continue;
    const rawQuantity =
      typeof line.quantity === 'string' ? line.quantity.replaceAll(',', '').trim() : typeof line.quantity === 'number' ? String(line.quantity) : '0';
    if (!/^\d+(?:\.\d+)?$/.test(rawQuantity)) throw new BadRequestException('Delivery quantities must be non-negative numbers.');
    const quantity = new Prisma.Decimal(rawQuantity);
    if (quantity.isZero()) continue;
    const orderLine = findOrderLine(line, orderLines, usedFallbackIds);
    if (!orderLine) {
      if (rejectUnknownLines) throw new BadRequestException('A Delivery Receipt item is not on the linked Sales Order.');
      continue;
    }
    totals.set(orderLine.id, (totals.get(orderLine.id) ?? new Prisma.Decimal(0)).plus(quantity));
  }
}

export async function assertDeliveryReceiptWithinOrder(
  tx: Prisma.TransactionClient,
  companyId: number,
  salesOrderId: bigint | null,
  formValues: unknown,
  currentReceiptId?: bigint,
) {
  if (!salesOrderId) return;
  const order = await tx.salesOrder.findFirst({
    where: { id: salesOrderId, companyId, deletedAt: null },
    include: { entries: { orderBy: { lineNo: 'asc' } } },
  });
  if (!order) throw new BadRequestException('The linked Sales Order is unavailable.');
  const postedReceipts = await tx.deliveryReceipt.findMany({
    where: { companyId, salesOrderId, status: 'Posted', deletedAt: null, ...(currentReceiptId ? { id: { not: currentReceiptId } } : {}) },
    select: { formValues: true },
  });
  const delivered = new Map<bigint, Prisma.Decimal>();
  for (const receipt of postedReceipts) addLineQuantities(delivered, receipt.formValues, order.entries, false);
  const requested = new Map<bigint, Prisma.Decimal>();
  addLineQuantities(requested, formValues, order.entries, true);
  for (const line of order.entries) {
    const total = (delivered.get(line.id) ?? new Prisma.Decimal(0)).plus(requested.get(line.id) ?? 0);
    if (total.greaterThan(line.quantity)) {
      throw new BadRequestException(`${line.itemCode || line.itemName} exceeds the remaining Sales Order quantity.`);
    }
  }
}
