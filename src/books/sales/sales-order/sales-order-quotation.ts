import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import type { SaveSalesOrderDto } from './dto/save-sales-order.dto';

type OrderWithEntries = Prisma.SalesOrderGetPayload<{ include: { entries: true } }>;
type QuotationWithEntries = Prisma.SalesQuotationGetPayload<{ include: { entries: true } }>;
type QuotationEntry = QuotationWithEntries['entries'][number];

export async function resolveQuotationOrder(
  tx: Prisma.TransactionClient,
  companyId: number,
  branchUnitId: number,
  dto: SaveSalesOrderDto,
  existing?: OrderWithEntries,
) {
  const values = dto.formValues;
  const previous = record(existing?.formValues);
  const sourceId = text(values.sourceQuotationId) || text(previous.sourceQuotationId);
  const referenceNo = text(previous.referenceNo) || text(values.referenceNo);
  if (!sourceId && !referenceNo) {
    const manualValues = { ...values };
    delete manualValues.sourceQuotationEntryIds;
    return { dto: { ...dto, formValues: manualValues } };
  }
  if (
    (previous.sourceQuotationId && sourceId !== previous.sourceQuotationId) ||
    (previous.referenceNo && text(values.referenceNo) !== previous.referenceNo) ||
    (existing && existing.branchUnitId !== branchUnitId)
  ) {
    throw new BadRequestException('The quotation and branch of a linked Sales Order cannot be changed.');
  }
  if (sourceId && !/^[1-9]\d*$/.test(sourceId)) throw new BadRequestException('Select a valid Sales Quotation.');

  const quote = await tx.salesQuotation.findFirst({
    where: { companyId, branchUnitId, deletedAt: null, ...(sourceId ? { id: BigInt(sourceId) } : { transactionNo: referenceNo }) },
    include: { entries: true },
  });
  if (!quote || quote.status !== 'Approved') throw new BadRequestException('Select an approved Sales Quotation from this branch.');
  const quoteId = quote.id.toString();
  const quoteValues = record(quote.formValues);
  const sources = new Map(quote.entries.map((entry) => [entry.id.toString(), entry]));
  const existingLines = existing && previous.referenceNo ? sourceLines(existing, quote) : undefined;
  const otherOrders = await tx.salesOrder.findMany({
    where: {
      companyId,
      branchUnitId,
      deletedAt: null,
      status: { notIn: ['Cancelled', 'CANCELLED', 'Canceled', 'CANCELED'] },
      ...(existing ? { id: { not: existing.id } } : {}),
      OR: [{ formValues: { path: ['sourceQuotationId'], equals: quoteId } }, { formValues: { path: ['referenceNo'], equals: quote.transactionNo } }],
    },
    include: { entries: { orderBy: { lineNo: 'asc' } } },
  });
  const allocated = new Map<string, Prisma.Decimal>();
  for (const order of otherOrders) {
    const lines = sourceLines(order, quote);
    for (const entry of order.entries) {
      const source = lines.get(entry.id.toString());
      if (!source) continue;
      const id = source.id.toString();
      allocated.set(id, (allocated.get(id) ?? new Prisma.Decimal(0)).plus(entry.quantity));
    }
  }

  const seen = new Set<string>();
  const sourceItems: Record<string, unknown>[] = [];
  const sourceQuotationEntryIds: string[] = [];
  const items = (Array.isArray(values.items) ? values.items : []).map((value) => {
    const item = record(value);
    const previousEntry = existing?.entries.find((entry) => entry.id.toString() === text(item.id));
    const source = existingLines ? existingLines.get(text(item.id)) : sources.get(text(item.sourceQuotationEntryId));
    if (!source || (existingLines && !previousEntry) || !sameItem(item, source)) {
      throw new BadRequestException('Use the original quotation lines. You can reduce quantities or remove lines.');
    }
    const id = source.id.toString();
    if (seen.has(id)) throw new BadRequestException('A quotation line can only appear once on this Sales Order.');
    seen.add(id);
    const requested = Number(item.quantity);
    const quantity = Number.isFinite(requested) ? new Prisma.Decimal(requested).toDecimalPlaces(6) : new Prisma.Decimal(0);
    const remaining = source.quantity.minus(allocated.get(id) ?? 0);
    if (quantity.lte(0) || quantity.gt(remaining) || (previousEntry && quantity.gt(previousEntry.quantity))) {
      throw new BadRequestException(
        `Enter a positive quantity within the remaining quotation balance for ${source.itemName} (${remaining.toString()} ${source.uom ?? ''}).`,
      );
    }
    sourceItems.push({
      discountMaintenanceId: source.discountMaintenanceId?.toString() ?? '',
      discountValueType: source.discountValueType === 'FIXED' ? 'Fixed' : 'Percentage',
      discountAmount: source.discountAmount.toNumber(),
      discountPercent: source.discountRate.toNumber(),
    });
    sourceQuotationEntryIds.push(id);
    return { ...item, sourceQuotationEntryId: id };
  });
  if (!items.length) throw new BadRequestException('Keep at least one quotation line on the Sales Order.');

  return {
    dto: {
      ...dto,
      customerName: existing?.customerName ?? quote.customerName,
      formValues: {
        ...values,
        partyCode: previous.partyCode ?? quoteValues.partyCode,
        referenceNo: quote.transactionNo,
        sourceQuotationId: quoteId,
        sourceQuotationEntryIds,
        items,
      },
    },
    sourceItems,
  };
}

function sourceLines(order: OrderWithEntries, quote: QuotationWithEntries) {
  const ids = record(order.formValues).sourceQuotationEntryIds;
  return new Map(
    order.entries.map((entry, index) => {
      const sourceId = Array.isArray(ids) ? ids[index] : undefined;
      const candidates =
        typeof sourceId === 'string'
          ? quote.entries.filter((source) => source.id.toString() === sourceId)
          : quote.entries.filter((source) => sameItem(entry, source));
      if (candidates.length !== 1) {
        throw new BadRequestException('An existing Sales Order has lines that cannot be matched to this quotation.');
      }
      return [entry.id.toString(), candidates[0]];
    }),
  );
}

export async function assertQuotationOrderBalances(
  tx: Prisma.TransactionClient,
  existing: QuotationWithEntries,
  submittedItems: unknown,
  branchUnitId: number,
) {
  const orders = await tx.salesOrder.findMany({
    where: {
      companyId: existing.companyId,
      deletedAt: null,
      status: { notIn: ['Cancelled', 'CANCELLED', 'Canceled', 'CANCELED'] },
      OR: [
        { formValues: { path: ['sourceQuotationId'], equals: existing.id.toString() } },
        { formValues: { path: ['referenceNo'], equals: existing.transactionNo } },
      ],
    },
    include: { entries: { orderBy: { lineNo: 'asc' } } },
  });
  if (!orders.length) return;
  if (branchUnitId !== existing.branchUnitId) {
    throw new BadRequestException('A Sales Quotation with linked orders cannot change branches.');
  }
  const allocated = new Map<string, Prisma.Decimal>();
  for (const order of orders) {
    const lines = sourceLines(order, existing);
    for (const line of order.entries) {
      const source = lines.get(line.id.toString());
      if (!source) continue;
      const id = source.id.toString();
      allocated.set(id, (allocated.get(id) ?? new Prisma.Decimal(0)).plus(line.quantity));
    }
  }
  const items = Array.isArray(submittedItems) ? submittedItems.map(record) : [];
  for (const [id, quantity] of allocated) {
    const source = existing.entries.find((entry) => entry.id.toString() === id);
    const item = items.find((entry) => text(entry.id) === id);
    const requested = Number(item?.quantity);
    if (!source || !item || !sameItem(item, source) || !Number.isFinite(requested) || new Prisma.Decimal(requested).lt(quantity)) {
      throw new BadRequestException('A quoted line with linked orders must retain its item and ordered quantity.');
    }
  }
}

function sameItem(item: Record<string, unknown>, source: QuotationEntry) {
  const itemId = text(item.itemId);
  const itemCode = text(item.itemCode);
  return Boolean((itemId || itemCode) && itemId === text(source.itemId) && itemCode === text(source.itemCode) && text(item.uom) === text(source.uom));
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}
