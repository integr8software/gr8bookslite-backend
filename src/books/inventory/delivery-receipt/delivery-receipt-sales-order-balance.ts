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

/**
 * Multi-SO DR (2026-11-26): a DR can deliver many Sales Orders of one customer. Each DR line carries
 * `sourceSalesOrderId`; an untagged line (legacy single-SO DR) belongs to the DR header `salesOrderId`.
 */
export function lineSalesOrderId(line: Record<string, unknown>, headerSalesOrderId: bigint | null | undefined): string {
  return str(line.sourceSalesOrderId) || (headerSalesOrderId ? headerSalesOrderId.toString() : '');
}

/** DR lines that deliver the given Sales Order. */
export function receiptLinesForSalesOrder(formValues: unknown, salesOrderId: bigint, headerSalesOrderId: bigint | null | undefined) {
  const id = salesOrderId.toString();
  return lineEntries(formValues).filter((line) => lineSalesOrderId(line, headerSalesOrderId) === id);
}

/** Every Sales Order id a DR delivers: the tagged line SOs plus the header SO. */
export function receiptSalesOrderIds(formValues: unknown, headerSalesOrderId: bigint | null | undefined): bigint[] {
  const ids = new Set<string>();
  if (headerSalesOrderId) ids.add(headerSalesOrderId.toString());
  for (const line of lineEntries(formValues)) {
    const id = str(line.sourceSalesOrderId);
    if (/^\d+$/.test(id)) ids.add(id);
  }
  return [...ids].map((id) => BigInt(id));
}

/** Prisma filter for DRs that deliver an SO, through the header column or the DR-SO link table. */
export function receiptsForSalesOrderWhere(salesOrderId: bigint): Prisma.DeliveryReceiptWhereInput {
  return { OR: [{ salesOrderId }, { salesOrderLinks: { some: { salesOrderId } } }] };
}

/**
 * Every positive DR line must name one of the DR's Sales Orders. With more than one SO on the DR,
 * the line must be tagged with `sourceSalesOrderId` so its qty counts against the right SO.
 */
export function assertReceiptLinesTagged(formValues: unknown, salesOrderIds: bigint[]) {
  if (!salesOrderIds.length) return;
  const allowed = new Set(salesOrderIds.map((id) => id.toString()));
  for (const line of lineEntries(formValues)) {
    if (quantity(line.quantity) <= 0) continue;
    const id = str(line.sourceSalesOrderId);
    if (id && !allowed.has(id)) throw new BadRequestException('A Delivery Receipt line refers to a Sales Order that is not on this Delivery Receipt.');
    if (!id && salesOrderIds.length > 1) throw new BadRequestException('Copy the lines from the Sales Orders so each line is linked to its Sales Order.');
  }
}

/** Same matching rule as the FIFO checks: direct SO entry id, else the single SO line with the same item code and UOM. */
function matchSalesOrderLine(line: Record<string, unknown>, orderLines: SalesOrderLine[]) {
  const sourceId = str(line.sourceSalesOrderEntryId);
  const direct = sourceId ? orderLines.find((candidate) => candidate.id.toString() === sourceId) : undefined;
  if (direct) return direct;
  const matches = orderLines.filter((candidate) => (candidate.itemCode ?? '') === str(line.itemCode) && (candidate.uom ?? '') === str(line.uom));
  return matches.length === 1 ? matches[0] : null;
}

function sumByOrderLine(lines: Record<string, unknown>[], orderLines: SalesOrderLine[], into = new Map<string, number>()) {
  for (const line of lines) {
    const orderLine = matchSalesOrderLine(line, orderLines);
    if (orderLine) into.set(orderLine.id.toString(), (into.get(orderLine.id.toString()) ?? 0) + quantity(line.quantity));
  }
  return into;
}

/** Qty per SO line on other DRs (given statuses) that deliver this SO. */
async function otherReceiptQuantities(
  db: Prisma.TransactionClient,
  input: { companyId: number; salesOrderId: bigint; orderLines: SalesOrderLine[]; statuses: string[]; excludeReceiptId?: bigint },
) {
  const receipts = await db.deliveryReceipt.findMany({
    where: {
      companyId: input.companyId,
      deletedAt: null,
      status: { in: input.statuses },
      ...receiptsForSalesOrderWhere(input.salesOrderId),
      ...(input.excludeReceiptId ? { id: { not: input.excludeReceiptId } } : {}),
    },
    select: { salesOrderId: true, formValues: true },
  });
  const totals = new Map<string, number>();
  for (const receipt of receipts) {
    sumByOrderLine(receiptLinesForSalesOrder(receipt.formValues, input.salesOrderId, receipt.salesOrderId), input.orderLines, totals);
  }
  return totals;
}

/** DR qty per matched SO line (used for the reversal audit trail). Unmatched DR lines are skipped. */
export function sumReceiptQuantitiesBySalesOrderLine(
  formValues: unknown,
  orderLines: SalesOrderLine[],
  scope?: { salesOrderId: bigint; headerSalesOrderId: bigint | null },
) {
  const lines = scope ? receiptLinesForSalesOrder(formValues, scope.salesOrderId, scope.headerSalesOrderId) : lineEntries(formValues);
  const totals = new Map<string, { salesOrderEntryId: string; itemCode: string; uom: string; quantity: number }>();
  for (const line of lines) {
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
 * Partial deliveries are allowed, but for every Sales Order on the DR the qty on all reserving DRs for an
 * SO line (other DRs + this DR) may not exceed the SO line qty. Balances are kept per SO.
 * `salesOrderId` is the DR header SO; the other SOs come from the line `sourceSalesOrderId` tags.
 */
export async function assertSalesOrderDeliveryBalance(
  db: Prisma.TransactionClient,
  input: { companyId: number; salesOrderId: bigint | null; formValues: unknown; excludeReceiptId?: bigint },
) {
  for (const salesOrderId of receiptSalesOrderIds(input.formValues, input.salesOrderId)) {
    const order = await db.salesOrder.findFirst({
      where: { companyId: input.companyId, id: salesOrderId },
      select: { transactionNo: true, entries: { select: { id: true, itemCode: true, uom: true, quantity: true } } },
    });
    if (!order?.entries.length) continue;

    const reservedByLineId = await otherReceiptQuantities(db, {
      companyId: input.companyId,
      salesOrderId,
      orderLines: order.entries,
      statuses: SalesOrderReservingDeliveryReceiptStatuses,
      excludeReceiptId: input.excludeReceiptId,
    });
    const currentByLineId = sumByOrderLine(receiptLinesForSalesOrder(input.formValues, salesOrderId, input.salesOrderId), order.entries);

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
}

/**
 * Multi-SO DR rule: only the newest Sales Order on a DR (FIFO: order date, then id) may stay partial.
 * Every older SO on the DR must be fully delivered by this DR plus the other DRs in `statuses`.
 * Save checks use the reserving statuses; posting uses Posted DRs only.
 */
export async function assertOnlyNewestSalesOrderPartial(
  db: Prisma.TransactionClient,
  input: { companyId: number; salesOrderId: bigint | null; formValues: unknown; excludeReceiptId?: bigint; statuses?: string[] },
) {
  const salesOrderIds = receiptSalesOrderIds(input.formValues, input.salesOrderId);
  if (salesOrderIds.length < 2) return;
  const orders = await db.salesOrder.findMany({
    where: { companyId: input.companyId, id: { in: salesOrderIds } },
    select: { id: true, transactionNo: true, orderDate: true, entries: { select: { id: true, itemCode: true, uom: true, quantity: true } } },
  });
  const sorted = [...orders].sort(compareSalesOrders);
  const newest = sorted[sorted.length - 1];
  for (const order of sorted.slice(0, -1)) {
    const delivered = await otherReceiptQuantities(db, {
      companyId: input.companyId,
      salesOrderId: order.id,
      orderLines: order.entries,
      statuses: input.statuses ?? SalesOrderReservingDeliveryReceiptStatuses,
      excludeReceiptId: input.excludeReceiptId,
    });
    sumByOrderLine(receiptLinesForSalesOrder(input.formValues, order.id, input.salesOrderId), order.entries, delivered);
    const open = order.entries.find((entry) => Number(entry.quantity) - (delivered.get(entry.id.toString()) ?? 0) > QuantityTolerance);
    if (open) {
      throw new BadRequestException(
        `Deliver the full remaining qty of older Sales Order ${order.transactionNo} (${open.itemCode || 'item'}). Only the newest Sales Order on this Delivery Receipt (${newest.transactionNo}) can be partial.`,
      );
    }
  }
}

/** FIFO order for Sales Orders: order date (calendar day), then id. Same rule as sales-flow-fifo.ts. */
export function compareSalesOrders(left: { id: bigint; orderDate: Date }, right: { id: bigint; orderDate: Date }) {
  const leftDay = left.orderDate.toISOString().slice(0, 10);
  const rightDay = right.orderDate.toISOString().slice(0, 10);
  if (leftDay !== rightDay) return leftDay < rightDay ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

/**
 * Delivery checks run before a DR is posted (status change or approval).
 * Accounting-Only DR (2026-11-20): no warehouse, opening-stock or available-stock check for this release;
 * only the delivery quantity controls against the linked Sales Orders:
 * - at least one line with a positive quantity
 * - every linked Sales Order is approved (row-locked for the check)
 * - every delivered line matches one line of its Sales Order (same item and UOM)
 * - posted qty per SO line stays within the SO line qty
 * - reserving DRs (Draft / For Approval / Posted) stay within the SO line qty
 * - only the newest SO on the DR may stay partial
 */
export async function assertReceiptReadyForPosting(db: Prisma.TransactionClient, companyId: number, receiptId: bigint) {
  const receipt = await db.deliveryReceipt.findFirst({
    where: { id: receiptId, companyId, deletedAt: null },
    select: { id: true, salesOrderId: true, formValues: true },
  });
  if (!receipt) throw new BadRequestException('Delivery Receipt not found.');
  const receiptLines = lineEntries(receipt.formValues).filter((line) => quantity(line.quantity) > 0);
  if (!receiptLines.length) throw new BadRequestException('Enter at least one item quantity before approving the Delivery Receipt.');
  const salesOrderIds = receiptSalesOrderIds(receipt.formValues, receipt.salesOrderId).sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  if (!salesOrderIds.length) return;
  assertReceiptLinesTagged(receipt.formValues, salesOrderIds);

  // Lock in id order so two DRs sharing SOs cannot deadlock.
  for (const salesOrderId of salesOrderIds) {
    await db.$queryRaw(Prisma.sql`SELECT "id" FROM "sales_orders" WHERE "id" = ${salesOrderId} FOR UPDATE`);
  }

  for (const salesOrderId of salesOrderIds) {
    const order = await db.salesOrder.findFirst({
      where: { id: salesOrderId, companyId, deletedAt: null, status: 'Approved' },
      select: { entries: { select: { id: true, itemId: true, itemCode: true, uom: true, quantity: true } } },
    });
    if (!order) throw new BadRequestException('Every linked Sales Order must be approved before posting.');

    const earlierReceipts = await db.deliveryReceipt.findMany({
      where: { companyId, deletedAt: null, status: 'Posted', id: { not: receiptId }, ...receiptsForSalesOrderWhere(salesOrderId) },
      select: { salesOrderId: true, formValues: true },
    });
    const ownLines = new Set(receiptLinesForSalesOrder(receipt.formValues, salesOrderId, receipt.salesOrderId).filter((line) => quantity(line.quantity) > 0));
    const postedByLineId = new Map<string, number>();
    for (const line of [
      ...earlierReceipts.flatMap((earlier) => receiptLinesForSalesOrder(earlier.formValues, salesOrderId, earlier.salesOrderId)),
      ...ownLines,
    ]) {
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
  }

  await assertSalesOrderDeliveryBalance(db, { companyId, salesOrderId: receipt.salesOrderId, formValues: receipt.formValues, excludeReceiptId: receiptId });
  await assertOnlyNewestSalesOrderPartial(db, {
    companyId,
    salesOrderId: receipt.salesOrderId,
    formValues: receipt.formValues,
    excludeReceiptId: receiptId,
    statuses: ['Posted'],
  });
}

/** Qty per Sales Order line already on reserving DRs (Draft, For Approval, Posted), keyed by SO entry id. */
export async function reservedDeliveryQuantitiesBySalesOrderLine(
  db: Prisma.TransactionClient,
  input: { companyId: number; salesOrderId: bigint; orderLines: SalesOrderLine[] },
) {
  return otherReceiptQuantities(db, { ...input, statuses: SalesOrderReservingDeliveryReceiptStatuses });
}
