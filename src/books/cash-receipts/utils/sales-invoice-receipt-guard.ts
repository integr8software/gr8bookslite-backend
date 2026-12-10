import { BadRequestException } from '@nestjs/common';
import { CollectionReceiptStatus, Prisma } from '#gr8neo/prisma/books';
import { CollectibleSalesInvoiceStatuses, receivableAmount, salesInvoiceCwtAmount } from '../collection-receipt/utils/collection-receipt-invoice-balance';
import { findSalesInvoiceOtherReceiptCollections, type SalesInvoiceOtherReceiptKind } from './sales-invoice-other-receipts';

const toCents = (value: Prisma.Decimal.Value) => Math.round(Number(value) * 100);

const ReceiptLabels: Record<SalesInvoiceOtherReceiptKind, string> = {
  OR: 'Official Receipt',
  AR: 'Acknowledgement Receipt',
  PVR: 'Provisional Receipt',
};

/** Gross amount posted Collection Receipts collected per Sales Invoice number. */
export async function findSalesInvoicePostedCollections(
  db: Pick<Prisma.TransactionClient, 'collectionReceipt'>,
  companyId: number,
  branchUnitId: number,
  invoiceNos: string[],
) {
  const collected = new Map<string, number>();
  if (!invoiceNos.length) return collected;
  const receipts = await db.collectionReceipt.findMany({
    where: { companyId, branchUnitId, deletedAt: null, status: CollectionReceiptStatus.POSTED, details: { some: { referenceNo: { in: invoiceNos } } } },
    select: { details: { select: { referenceNo: true, grossAmount: true } } },
  });
  for (const receipt of receipts)
    for (const detail of receipt.details) {
      if (!detail.referenceNo || !invoiceNos.includes(detail.referenceNo)) continue;
      collected.set(detail.referenceNo, (toCents(collected.get(detail.referenceNo) ?? 0) + toCents(detail.grossAmount)) / 100);
    }
  return collected;
}

/**
 * Official, Acknowledgement and Provisional Receipts collect a Sales Invoice the same way a Collection Receipt does.
 * For each line whose reference is a Sales Invoice number, the guard enforces three rules:
 * - the invoice must be Approved or Posted;
 * - a line must not withhold CWT the invoice already deducted;
 * - all receipts together (posted CRs plus open OR, AR and PR) must not collect more than the invoice's receivable.
 * References that are not Sales Invoice numbers (Cash Advance, Service Invoice, free text) pass unchanged.
 */
export async function assertSalesInvoiceReceiptCollection(
  db: Prisma.TransactionClient,
  input: {
    companyId: number;
    branchUnitId: number;
    kind: SalesInvoiceOtherReceiptKind;
    receiptId: bigint;
    details: Array<{
      referenceNo?: string | null;
      grossAmount: Prisma.Decimal.Value;
      cwtPercent?: Prisma.Decimal.Value | null;
      ewtAmount?: Prisma.Decimal.Value | null;
    }>;
  },
) {
  const references = [...new Set(input.details.map((detail) => detail.referenceNo?.trim()).filter((value): value is string => !!value))];
  if (!references.length) return;
  const invoices = await db.salesInvoice.findMany({
    where: { companyId: input.companyId, branchUnitId: input.branchUnitId, deletedAt: null, transactionNo: { in: references } },
    select: { id: true, transactionNo: true, status: true, formValues: true, grossAmount: true },
    orderBy: { id: 'asc' },
  });
  if (!invoices.length) return;
  const label = ReceiptLabels[input.kind];
  for (const invoice of invoices) {
    if (!CollectibleSalesInvoiceStatuses.includes(invoice.status)) {
      throw new BadRequestException(`Post Sales Invoice ${invoice.transactionNo} before collecting it with this ${label}.`);
    }
    if (salesInvoiceCwtAmount(invoice.formValues) <= 0) continue;
    const withheld = input.details.find(
      (detail) => detail.referenceNo?.trim() === invoice.transactionNo && (Number(detail.cwtPercent ?? 0) > 0 || Number(detail.ewtAmount ?? 0) > 0),
    );
    if (withheld) {
      throw new BadRequestException(`CWT is already recorded on Sales Invoice ${invoice.transactionNo}; remove the CWT code from this ${label} line.`);
    }
  }
  for (const invoice of invoices) {
    await db.$queryRaw(Prisma.sql`SELECT "id" FROM "sales_invoices" WHERE "id" = ${invoice.id} FOR UPDATE`);
  }
  const invoiceNos = invoices.map((invoice) => invoice.transactionNo);
  const [collectionReceipts, otherReceipts] = await Promise.all([
    findSalesInvoicePostedCollections(db, input.companyId, input.branchUnitId, invoiceNos),
    findSalesInvoiceOtherReceiptCollections(db, input.companyId, input.branchUnitId, invoiceNos, { kind: input.kind, id: input.receiptId }),
  ]);
  for (const invoice of invoices) {
    const currentCents = input.details
      .filter((detail) => detail.referenceNo?.trim() === invoice.transactionNo)
      .reduce((sum, detail) => sum + toCents(detail.grossAmount), 0);
    const collectedCents = toCents(collectionReceipts.get(invoice.transactionNo) ?? 0) + toCents(otherReceipts.get(invoice.transactionNo) ?? 0);
    if (collectedCents + currentCents > toCents(receivableAmount(invoice))) {
      throw new BadRequestException(`${label} exceeds the unpaid balance of Sales Invoice ${invoice.transactionNo}.`);
    }
  }
}
