import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function string(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

function lines(value: unknown): Record<string, unknown>[] {
  const entries = object(value).lineItems;
  return Array.isArray(entries) ? entries.map(object) : [];
}

export async function assertSalesInvoiceReceiptBalance(
  db: Prisma.TransactionClient,
  companyId: number,
  invoiceId: bigint,
  nextValues?: Record<string, unknown>,
  // Drafts may hold zero-qty lines while being edited; only the over-invoicing check applies to them.
  options: { allowZeroQuantity?: boolean } = {},
) {
  const invoice = await db.salesInvoice.findFirst({
    where: { id: invoiceId, companyId, deletedAt: null },
    select: { formValues: true, branchUnitId: true },
  });
  if (!invoice) throw new BadRequestException('Sales Invoice not found.');
  const values = nextValues ?? object(invoice.formValues);
  const receiptNumbers = string(values.drNo)
    .split(/[,;\r\n]+/)
    .map((number) => number.trim())
    .filter(Boolean);
  if (!receiptNumbers.length) return;
  const receipts = await db.deliveryReceipt.findMany({
    where: { companyId, branchUnitId: invoice.branchUnitId, deletedAt: null, status: 'Posted', transactionNo: { in: receiptNumbers } },
    select: { id: true, transactionNo: true, formValues: true },
    orderBy: { id: 'asc' },
  });
  if (receipts.length !== new Set(receiptNumbers).size)
    throw new BadRequestException('Approve every referenced Delivery Receipt before posting the Sales Invoice.');
  for (const receipt of receipts) {
    await db.$queryRaw(Prisma.sql`SELECT "id" FROM "delivery_receipts" WHERE "id" = ${receipt.id} FOR UPDATE`);
  }
  const sourceLines = new Map<string, { quantity: Prisma.Decimal; itemCode: string; uom: string }>();
  for (const receipt of receipts) {
    const entries = object(receipt.formValues).lineEntries;
    if (!Array.isArray(entries)) continue;
    for (const [index, raw] of entries.entries()) {
      const entry = object(raw);
      const id = string(entry.id) || `legacy-dr-line-${index}`;
      sourceLines.set(`${receipt.transactionNo}:${id}`, {
        quantity: new Prisma.Decimal(string(entry.quantity) || 0),
        itemCode: string(entry.itemCode),
        uom: string(entry.uom),
      });
    }
  }
  const allocated = new Map<string, Prisma.Decimal>();
  const addInvoiceLines = (formValues: unknown, isCurrent = false) => {
    for (const line of lines(formValues)) {
      const refNo = string(line.refNo);
      if (!receiptNumbers.includes(refNo)) continue;
      if (isCurrent && options.allowZeroQuantity && !new Prisma.Decimal(string(line.quantity) || 0).gt(0)) continue;
      const itemCode = string(line.itemCode);
      const uom = string(line.uom);
      const sourceId = string(line.sourceDeliveryReceiptLineId);
      const matches = [...sourceLines.entries()].filter(
        ([key, source]) => key.startsWith(`${refNo}:`) && (sourceId ? key === `${refNo}:${sourceId}` : source.itemCode === itemCode && source.uom === uom),
      );
      if (matches.length !== 1) throw new BadRequestException('Each invoiced item must match one Delivery Receipt line.');
      const [key, source] = matches[0];
      if (source.itemCode !== itemCode || source.uom !== uom) throw new BadRequestException('Invoiced item and UOM must match the Delivery Receipt.');
      const quantity = new Prisma.Decimal(string(line.quantity) || 0);
      if (!quantity.gt(0)) throw new BadRequestException('Invoiced quantity must be positive.');
      allocated.set(key, (allocated.get(key) ?? new Prisma.Decimal(0)).plus(quantity));
    }
  };
  const priorInvoices = await db.salesInvoice.findMany({
    where: { companyId, deletedAt: null, status: { in: ['Approved', 'Posted', 'Closed'] }, id: { not: invoiceId } },
    select: { formValues: true },
  });
  for (const prior of priorInvoices) addInvoiceLines(prior.formValues);
  addInvoiceLines(values, true);
  for (const [key, quantity] of allocated) {
    if (quantity.gt(sourceLines.get(key)!.quantity)) {
      throw new BadRequestException('Invoiced quantity cannot exceed the remaining Delivery Receipt quantity.');
    }
  }
}
