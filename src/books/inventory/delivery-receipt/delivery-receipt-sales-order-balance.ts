import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';

// DRs that reserve Sales Order qty. Cancelled, Disapproved and deleted DRs free their qty.
export const SalesOrderReservingDeliveryReceiptStatuses = ['Draft', 'For Approval', 'Posted'];

const QuantityTolerance = 0.000001;

type SalesOrderLine = { id: bigint; itemCode: string | null; uom: string | null; quantity: Prisma.Decimal | number };

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function quantity(value: unknown): number {
  const parsed = Number(typeof value === 'string' ? value.replace(/,/g, '') : value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function lineEntries(formValues: unknown): Record<string, unknown>[] {
  const entries = obj(formValues).lineEntries;
  return Array.isArray(entries) ? entries.map(obj) : [];
}

function formatQuantity(value: number) {
  return (Math.round(value * 1e6) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 6 });
}

/** Same matching rule as the FIFO checks: direct SO entry id, else the single SO line with the same item code and UOM. */
function matchSalesOrderLine(line: Record<string, unknown>, orderLines: SalesOrderLine[]) {
  const sourceId = str(line.sourceSalesOrderEntryId);
  const direct = sourceId ? orderLines.find((candidate) => candidate.id.toString() === sourceId) : undefined;
  if (direct) return direct;
  const matches = orderLines.filter((candidate) => (candidate.itemCode ?? '') === str(line.itemCode) && (candidate.uom ?? '') === str(line.uom));
  return matches.length === 1 ? matches[0] : null;
}

/** DR qty per matched SO line (used for the reversal audit trail). Unmatched DR lines are skipped. */
export function sumReceiptQuantitiesBySalesOrderLine(formValues: unknown, orderLines: SalesOrderLine[]) {
  const totals = new Map<string, { salesOrderEntryId: string; itemCode: string; uom: string; quantity: number }>();
  for (const line of lineEntries(formValues)) {
    const orderLine = matchSalesOrderLine(line, orderLines);
    const lineQuantity = quantity(line.quantity);
    if (!orderLine || lineQuantity <= 0) continue;
    const key = orderLine.id.toString();
    const current = totals.get(key) ?? { salesOrderEntryId: key, itemCode: orderLine.itemCode ?? '', uom: orderLine.uom ?? '', quantity: 0 };
    current.quantity = Math.round((current.quantity + lineQuantity) * 1e6) / 1e6;
    totals.set(key, current);
  }
  return [...totals.values()];
}

/**
 * Partial deliveries are allowed, but the qty on all reserving DRs for an SO line
 * (other DRs + this DR) may not exceed the SO line qty.
 */
export async function assertSalesOrderDeliveryBalance(
  db: Prisma.TransactionClient,
  input: { companyId: number; salesOrderId: bigint | null; formValues: unknown; excludeReceiptId?: bigint },
) {
  if (!input.salesOrderId) return;
  const order = await db.salesOrder.findFirst({
    where: { companyId: input.companyId, id: input.salesOrderId },
    select: { transactionNo: true, entries: { select: { id: true, itemCode: true, uom: true, quantity: true } } },
  });
  if (!order?.entries.length) return;

  const otherReceipts = await db.deliveryReceipt.findMany({
    where: {
      companyId: input.companyId,
      salesOrderId: input.salesOrderId,
      deletedAt: null,
      status: { in: SalesOrderReservingDeliveryReceiptStatuses },
      ...(input.excludeReceiptId ? { id: { not: input.excludeReceiptId } } : {}),
    },
    select: { formValues: true },
  });

  const reservedByLineId = new Map<string, number>();
  for (const receipt of otherReceipts) {
    for (const line of lineEntries(receipt.formValues)) {
      const orderLine = matchSalesOrderLine(line, order.entries);
      if (orderLine) reservedByLineId.set(orderLine.id.toString(), (reservedByLineId.get(orderLine.id.toString()) ?? 0) + quantity(line.quantity));
    }
  }

  const currentByLineId = new Map<string, number>();
  for (const line of lineEntries(input.formValues)) {
    const orderLine = matchSalesOrderLine(line, order.entries);
    if (orderLine) currentByLineId.set(orderLine.id.toString(), (currentByLineId.get(orderLine.id.toString()) ?? 0) + quantity(line.quantity));
  }

  for (const orderLine of order.entries) {
    const lineId = orderLine.id.toString();
    const current = currentByLineId.get(lineId) ?? 0;
    if (current <= 0) continue;
    const remaining = Math.max(Number(orderLine.quantity) - (reservedByLineId.get(lineId) ?? 0), 0);
    if (current > remaining + QuantityTolerance) {
      throw new BadRequestException(
        `DR qty for ${orderLine.itemCode || 'item'} (${formatQuantity(current)}) exceeds the remaining Sales Order ${order.transactionNo} qty (${formatQuantity(remaining)}).`,
      );
    }
  }
}

/**
 * Delivery checks run before a DR is posted (status change or approval).
 * Accounting-Only DR (2026-11-20): no warehouse, opening-stock or available-stock check for this release;
 * only the delivery quantity controls against the linked Sales Order:
 * - at least one line with a positive quantity
 * - the linked Sales Order is approved (row-locked for the check)
 * - every delivered line matches one Sales Order line (same item and UOM)
 * - posted qty per SO line stays within the SO line qty
 * - reserving DRs (Draft / For Approval / Posted) stay within the SO line qty
 */
export async function assertReceiptReadyForPosting(db: Prisma.TransactionClient, companyId: number, receiptId: bigint) {
  const receipt = await db.deliveryReceipt.findFirst({
    where: { id: receiptId, companyId, deletedAt: null },
    select: { id: true, salesOrderId: true, formValues: true },
  });
  if (!receipt) throw new BadRequestException('Delivery Receipt not found.');
  const receiptLines = lineEntries(receipt.formValues).filter((line) => quantity(line.quantity) > 0);
  if (!receiptLines.length) throw new BadRequestException('Enter at least one item quantity before approving the Delivery Receipt.');
  if (!receipt.salesOrderId) return;

  await db.$queryRaw(Prisma.sql`SELECT "id" FROM "sales_orders" WHERE "id" = ${receipt.salesOrderId} FOR UPDATE`);
  const order = await db.salesOrder.findFirst({
    where: { id: receipt.salesOrderId, companyId, deletedAt: null, status: 'Approved' },
    select: { entries: { select: { id: true, itemId: true, itemCode: true, uom: true, quantity: true } } },
  });
  if (!order) throw new BadRequestException('The linked Sales Order must be approved before posting.');

  const earlierReceipts = await db.deliveryReceipt.findMany({
    where: { companyId, salesOrderId: receipt.salesOrderId, deletedAt: null, status: 'Posted', id: { not: receiptId } },
    select: { formValues: true },
  });
  const ownLines = new Set(receiptLines);
  const postedByLineId = new Map<string, number>();
  for (const line of [...earlierReceipts.flatMap((earlier) => lineEntries(earlier.formValues)), ...receiptLines]) {
    const lineQuantity = quantity(line.quantity);
    if (lineQuantity <= 0) continue;
    const itemId = str(line.itemId);
    const itemCode = str(line.itemCode);
    const uom = str(line.uom);
    const direct = order.entries.find((entry) => entry.id.toString() === str(line.sourceSalesOrderEntryId));
    const candidates = order.entries.filter(
      (entry) => (itemId && entry.itemId ? entry.itemId === itemId : Boolean(itemCode) && entry.itemCode === itemCode) && (entry.uom ?? '') === uom,
    );
    const entry = direct ?? (candidates.length === 1 ? candidates[0] : null);
    if (!entry) {
      if (ownLines.has(line)) throw new BadRequestException('Every delivered line must match one Sales Order line.');
      continue;
    }
    if (
      ownLines.has(line) &&
      ((itemId && entry.itemId && entry.itemId !== itemId) || (itemCode && entry.itemCode !== itemCode) || (uom && entry.uom !== uom))
    ) {
      throw new BadRequestException('Delivered item identity and UOM must match the Sales Order line.');
    }
    postedByLineId.set(entry.id.toString(), (postedByLineId.get(entry.id.toString()) ?? 0) + lineQuantity);
  }
  for (const entry of order.entries) {
    if ((postedByLineId.get(entry.id.toString()) ?? 0) > Number(entry.quantity) + QuantityTolerance) {
      throw new BadRequestException('Delivery quantity cannot exceed the linked Sales Order quantity.');
    }
  }

  await assertSalesOrderDeliveryBalance(db, { companyId, salesOrderId: receipt.salesOrderId, formValues: receipt.formValues, excludeReceiptId: receiptId });
}
