import { BadRequestException } from '@nestjs/common';
import { CollectionReceiptStatus, Prisma } from '#gr8neo/prisma/books';
import { receiptLinesForSalesOrder, receiptSalesOrderIds } from '../inventory/delivery-receipt/delivery-receipt-sales-order-balance';
import { compareNumberedDocuments } from './sales-document-number-order';

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function rows(value: unknown, key: string): Record<string, unknown>[] {
  const entries = obj(value)[key];
  return Array.isArray(entries) ? entries.map(obj) : [];
}

function sameCustomer(left: string, right: string, leftCode = '', rightCode = ''): boolean {
  if (leftCode && rightCode) return leftCode.trim().toLowerCase() === rightCode.trim().toLowerCase();
  return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

/**
 * FIFO order: document date (calendar day), then record id (creation order). Approval time is not used,
 * so editing and re-approving a document does not move it behind newer documents.
 */
function older(source: { id: bigint; documentDate: Date }, selected: { id: bigint; documentDate: Date }): boolean {
  const sourceDay = source.documentDate.toISOString().slice(0, 10);
  const selectedDay = selected.documentDate.toISOString().slice(0, 10);
  return sourceDay < selectedDay || (sourceDay === selectedDay && source.id < selected.id);
}

function number(value: unknown): number {
  const parsed = Number(typeof value === 'string' ? value.replace(/,/g, '') : value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function assertFirstQuotationForOrder(db: Prisma.TransactionClient, companyId: number, orderId: bigint) {
  const order = await db.salesOrder.findFirst({
    where: { companyId, id: orderId, deletedAt: null },
    select: { id: true, branchUnitId: true, customerName: true, formValues: true },
  });
  if (!order) return;
  const values = obj(order.formValues);
  const sourceId = str(values.sourceQuotationId);
  const sourceNo = str(values.referenceNo);
  if (!sourceId && !sourceNo) return;
  const quotations = await db.salesQuotation.findMany({
    where: { companyId, branchUnitId: order.branchUnitId, deletedAt: null, status: 'Approved' },
    include: { entries: true },
  });
  const selected = quotations.find((quote) => quote.id.toString() === sourceId || (!sourceId && quote.transactionNo === sourceNo));
  if (!selected) return;
  const earlier = quotations.filter(
    (quote) =>
      sameCustomer(quote.customerName, selected.customerName, str(obj(quote.formValues).partyCode), str(obj(selected.formValues).partyCode)) &&
      older({ id: quote.id, documentDate: quote.quotationDate }, { id: selected.id, documentDate: selected.quotationDate }),
  );
  if (!earlier.length) return;
  const orders = await db.salesOrder.findMany({
    where: { companyId, branchUnitId: order.branchUnitId, deletedAt: null, status: { notIn: ['Cancelled', 'CANCELLED', 'Canceled', 'CANCELED'] } },
    include: { entries: { orderBy: { lineNo: 'asc' } } },
  });
  for (const quote of earlier) {
    const remaining = new Map(quote.entries.map((line) => [line.id.toString(), Number(line.quantity)]));
    for (const linked of orders) {
      const linkedValues = obj(linked.formValues);
      if (
        str(linkedValues.sourceQuotationId) !== quote.id.toString() &&
        !(str(linkedValues.referenceNo) === quote.transactionNo && !str(linkedValues.sourceQuotationId))
      )
        continue;
      const ids = Array.isArray(linkedValues.sourceQuotationEntryIds) ? linkedValues.sourceQuotationEntryIds : [];
      for (const [index, line] of linked.entries.entries()) {
        const direct = quote.entries.find((candidate) => candidate.id.toString() === ids[index]);
        const matches = quote.entries.filter((candidate) => candidate.itemCode === line.itemCode && candidate.uom === line.uom);
        const source = direct ?? (matches.length === 1 ? matches[0] : null);
        if (source) remaining.set(source.id.toString(), (remaining.get(source.id.toString()) ?? 0) - Number(line.quantity));
      }
    }
    if ([...remaining.values()].some((quantity) => quantity > 0.000001)) {
      throw new BadRequestException(`Complete older Sales Quotation ${quote.transactionNo} before approving this Sales Order (FIFO).`);
    }
  }
}

/**
 * FIFO for DR posting. A DR can deliver many SOs of one customer (only the newest SO on it may stay partial,
 * checked in delivery-receipt-sales-order-balance.ts). Every other approved SO of the same customer that is
 * older than the newest SO on this DR, and not on this DR, must already be fully delivered by posted DRs.
 */
export async function assertFirstOrderForReceipt(db: Prisma.TransactionClient, companyId: number, receiptId: bigint) {
  const receipt = await db.deliveryReceipt.findFirst({
    where: { companyId, id: receiptId, deletedAt: null },
    select: { salesOrderId: true, branchUnitId: true, formValues: true, salesOrderLinks: { select: { salesOrderId: true } } },
  });
  if (!receipt) return;
  const receiptOrderIds = new Set([
    ...receiptSalesOrderIds(receipt.formValues, receipt.salesOrderId).map((id) => id.toString()),
    ...receipt.salesOrderLinks.map((link) => link.salesOrderId.toString()),
  ]);
  if (!receiptOrderIds.size) return;
  const orders = await db.salesOrder.findMany({
    where: { companyId, branchUnitId: receipt.branchUnitId, deletedAt: null, status: 'Approved' },
    include: { entries: true },
  });
  const selectedOrders = orders.filter((order) => receiptOrderIds.has(order.id.toString()));
  if (!selectedOrders.length) return;
  const selected = selectedOrders.reduce((newest, order) =>
    older({ id: newest.id, documentDate: newest.orderDate }, { id: order.id, documentDate: order.orderDate }) ? order : newest,
  );
  const earlier = orders.filter(
    (order) =>
      !receiptOrderIds.has(order.id.toString()) &&
      sameCustomer(order.customerName, selected.customerName, str(obj(order.formValues).partyCode), str(obj(selected.formValues).partyCode)) &&
      older({ id: order.id, documentDate: order.orderDate }, { id: selected.id, documentDate: selected.orderDate }),
  );
  if (!earlier.length) return;
  const posted = await db.deliveryReceipt.findMany({
    where: { companyId, branchUnitId: receipt.branchUnitId, deletedAt: null, status: 'Posted' },
    select: { salesOrderId: true, salesOrderNoSnapshot: true, formValues: true, salesOrderLinks: { select: { salesOrderId: true } } },
  });
  for (const order of earlier) {
    const remaining = new Map(order.entries.map((line) => [line.id.toString(), Number(line.quantity)]));
    for (const delivered of posted) {
      const linked = delivered.salesOrderId === order.id || delivered.salesOrderLinks.some((link) => link.salesOrderId === order.id);
      // Legacy DRs without a header SO id: match by SO number.
      const legacyHeader =
        !delivered.salesOrderId && (delivered.salesOrderNoSnapshot === order.transactionNo || str(obj(delivered.formValues).soNo) === order.transactionNo);
      if (!linked && !legacyHeader) continue;
      const lines = legacyHeader
        ? rows(delivered.formValues, 'lineEntries')
        : receiptLinesForSalesOrder(delivered.formValues, order.id, delivered.salesOrderId);
      for (const line of lines) {
        const direct = order.entries.find((candidate) => candidate.id.toString() === str(line.sourceSalesOrderEntryId));
        const matches = order.entries.filter((candidate) => candidate.itemCode === str(line.itemCode) && candidate.uom === str(line.uom));
        const source = direct ?? (matches.length === 1 ? matches[0] : null);
        if (source) remaining.set(source.id.toString(), (remaining.get(source.id.toString()) ?? 0) - number(line.quantity));
      }
    }
    if ([...remaining.values()].some((quantity) => quantity > 0.000001)) {
      throw new BadRequestException(`Complete older Sales Order ${order.transactionNo} before posting this Delivery Receipt (FIFO).`);
    }
  }
}

export async function assertFirstReceiptForInvoice(db: Prisma.TransactionClient, companyId: number, invoiceId: bigint) {
  const invoice = await db.salesInvoice.findFirst({ where: { companyId, id: invoiceId, deletedAt: null }, select: { branchUnitId: true, formValues: true } });
  if (!invoice) return;
  const selectedNos = str(obj(invoice.formValues).drNo)
    .split(/[,;\r\n]+/)
    .map((value) => value.trim())
    .filter(Boolean);
  if (!selectedNos.length) return;
  const receipts = await db.deliveryReceipt.findMany({
    where: { companyId, branchUnitId: invoice.branchUnitId, deletedAt: null, status: 'Posted' },
    select: { id: true, transactionNo: true, temporaryId: true, customerName: true, partyCodeSnapshot: true, formValues: true, documentDate: true },
  });
  const selected = receipts.filter((receipt) => selectedNos.includes(receipt.transactionNo));
  if (!selected.length) return;
  const invoices = await db.salesInvoice.findMany({
    where: { companyId, branchUnitId: invoice.branchUnitId, deletedAt: null, status: { in: ['Approved', 'Posted', 'Closed'] }, id: { not: invoiceId } },
    select: { formValues: true },
  });
  for (const source of selected) {
    for (const olderReceipt of receipts.filter(
      (candidate) =>
        sameCustomer(candidate.customerName, source.customerName, candidate.partyCodeSnapshot ?? '', source.partyCodeSnapshot ?? '') &&
        // DR order: document date, then official DR number (natural), then id.
        compareNumberedDocuments(candidate, source) < 0,
    )) {
      const sourceLines = rows(olderReceipt.formValues, 'lineEntries');
      const remaining = new Map(sourceLines.map((line, index) => [str(line.id) || `legacy-dr-line-${index}`, number(line.quantity)]));
      for (const posted of [...invoices, invoice]) {
        for (const line of rows(posted.formValues, 'lineItems').filter((entry) => str(entry.refNo) === olderReceipt.transactionNo)) {
          const direct = str(line.sourceDeliveryReceiptLineId);
          const matches = sourceLines
            .map((entry, index) => ({ entry, id: str(entry.id) || `legacy-dr-line-${index}` }))
            .filter(({ entry }) => str(entry.itemCode) === str(line.itemCode) && str(entry.uom) === str(line.uom));
          const key = remaining.has(direct) ? direct : matches.length === 1 ? matches[0].id : '';
          if (key) remaining.set(key, (remaining.get(key) ?? 0) - number(line.quantity));
        }
      }
      if ([...remaining.values()].some((quantity) => quantity > 0.000001)) {
        throw new BadRequestException(`Complete older Delivery Receipt ${olderReceipt.transactionNo} before approving this Sales Invoice (FIFO).`);
      }
    }
  }
}

export async function assertFirstInvoiceForCollection(db: Prisma.TransactionClient, companyId: number, receiptId: bigint) {
  const receipt = await db.collectionReceipt.findFirst({ where: { companyId, id: receiptId, deletedAt: null }, include: { details: true } });
  if (!receipt?.details?.length) return;
  const selectedNos = new Set(receipt.details.map((line) => line.referenceNo).filter((value): value is string => !!value));
  const invoices = await db.salesInvoice.findMany({
    where: { companyId, branchUnitId: receipt.branchUnitId, deletedAt: null, status: { in: ['Approved', 'Posted'] } },
    select: { id: true, transactionNo: true, customerName: true, grossAmount: true, formValues: true, invoiceDate: true },
  });
  const selected = invoices.filter((invoice) => selectedNos.has(invoice.transactionNo));
  if (!selected.length) return;
  const posted = await db.collectionReceipt.findMany({
    where: { companyId, branchUnitId: receipt.branchUnitId, deletedAt: null, status: CollectionReceiptStatus.POSTED, id: { not: receiptId } },
    select: { details: { select: { referenceNo: true, grossAmount: true } } },
  });
  for (const source of selected) {
    for (const olderInvoice of invoices.filter(
      (candidate) =>
        sameCustomer(
          candidate.customerName,
          source.customerName,
          str(obj(candidate.formValues).vceCode) || str(obj(candidate.formValues).billToCode),
          str(obj(source.formValues).vceCode) || str(obj(source.formValues).billToCode),
        ) &&
        // SI order: invoice date, then official SI number (natural), then id.
        compareNumberedDocuments(
          { id: candidate.id, documentDate: candidate.invoiceDate, transactionNo: candidate.transactionNo },
          { id: source.id, documentDate: source.invoiceDate, transactionNo: source.transactionNo },
        ) < 0,
    )) {
      const values = obj(olderInvoice.formValues);
      const accountEntries = rows({ entries: values.accountEntries }, 'entries');
      const receivable =
        accountEntries.find((entry) => entry.id === 'accounts-receivable') ??
        accountEntries.find((entry) => /^accounts (?:receivable|payable)\b/i.test(str(entry.accountTitle)));
      const balance = number(receivable?.debit) || number(receivable?.credit) || Number(olderInvoice.grossAmount);
      const collected = [...posted.flatMap((record) => record.details), ...receipt.details]
        .filter((detail) => detail.referenceNo === olderInvoice.transactionNo)
        .reduce((sum, detail) => sum + Number(detail.grossAmount), 0);
      if (balance - collected > 0.005) {
        throw new BadRequestException(`Complete older Sales Invoice ${olderInvoice.transactionNo} before posting this Collection Receipt (FIFO).`);
      }
    }
  }
}
