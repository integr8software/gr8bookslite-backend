import { BadRequestException } from '@nestjs/common';
import { BillingInvoiceStatus, CollectionReceiptStatus, Prisma } from '#gr8neo/prisma/books';
import { findSalesInvoiceOtherReceiptCollections } from '../../utils/sales-invoice-other-receipts';

/** Sales Invoice statuses a receipt (CR, OR, AR or PR) can collect. */
export const CollectibleSalesInvoiceStatuses = ['Approved', 'Posted'];

/** The receivable line of a Sales Invoice's accounting entries: the account a receipt credits. */
export function salesInvoiceReceivableEntry(formValues: Prisma.JsonValue) {
  const values = formValues;
  const entries = values && typeof values === 'object' && !Array.isArray(values) && Array.isArray(values.accountEntries) ? values.accountEntries : [];
  const receivable =
    entries.find((entry) => entry && typeof entry === 'object' && !Array.isArray(entry) && entry.id === 'accounts-receivable') ??
    entries.find(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        !Array.isArray(entry) &&
        typeof entry.accountTitle === 'string' &&
        /^accounts (?:receivable|payable)\b/i.test(entry.accountTitle),
    );
  return receivable && typeof receivable === 'object' && !Array.isArray(receivable) ? receivable : null;
}

/** Amount a Sales Invoice leaves to collect: its receivable entry, or the gross amount when there is none. */
export function receivableAmount(invoice: { formValues: Prisma.JsonValue; grossAmount: Prisma.Decimal }) {
  const receivable = salesInvoiceReceivableEntry(invoice.formValues);
  if (receivable && typeof receivable === 'object' && !Array.isArray(receivable)) {
    const debitValue = receivable.debit;
    const creditValue = receivable.credit;
    const debit = new Prisma.Decimal((typeof debitValue === 'string' || typeof debitValue === 'number' ? String(debitValue) : '0').replace(/,/g, ''));
    const credit = new Prisma.Decimal((typeof creditValue === 'string' || typeof creditValue === 'number' ? String(creditValue) : '0').replace(/,/g, ''));
    if (debit.gt(0)) return debit;
    if (credit.gt(0)) return credit;
  }
  return invoice.grossAmount;
}

/** CWT already deducted on the Sales Invoice (formValues.ewtAmount). */
export function salesInvoiceCwtAmount(formValues: Prisma.JsonValue) {
  const values = formValues && typeof formValues === 'object' && !Array.isArray(formValues) ? formValues : {};
  const raw = (values as Record<string, unknown>).ewtAmount;
  const amount = Number(typeof raw === 'number' ? raw : typeof raw === 'string' ? raw.replace(/,/g, '') : 0);
  return Number.isFinite(amount) ? amount : 0;
}

/** Sales Invoice numbers among `references` whose CWT was already deducted on the invoice. */
export async function findSalesInvoicesWithCwt(
  db: Pick<Prisma.TransactionClient, 'salesInvoice'>,
  companyId: number,
  branchUnitId: number,
  references: string[],
) {
  if (!references.length) return [];
  const invoices = await db.salesInvoice.findMany({
    where: { companyId, branchUnitId, deletedAt: null, transactionNo: { in: references } },
    select: { transactionNo: true, formValues: true },
  });
  return invoices.filter((invoice) => salesInvoiceCwtAmount(invoice.formValues) > 0).map((invoice) => invoice.transactionNo);
}

/** Rejects a Collection Receipt that would collect more than the unpaid balance of a referenced Sales Invoice or Billing Invoice. */
export async function assertCollectionReceiptInvoiceBalance(db: Prisma.TransactionClient, companyId: number, receiptId: bigint) {
  const receipt = await db.collectionReceipt.findFirst({
    where: { companyId, id: receiptId, deletedAt: null },
    include: { details: true },
  });
  if (!receipt) throw new BadRequestException('Collection Receipt not found.');
  const currentDetails = receipt.details ?? [];
  const references = [...new Set(currentDetails.map((detail) => detail.referenceNo).filter((value): value is string => !!value))];
  if (!references.length) return;
  const invoices = await db.salesInvoice.findMany({
    where: {
      companyId,
      branchUnitId: receipt.branchUnitId,
      deletedAt: null,
      status: { in: CollectibleSalesInvoiceStatuses },
      transactionNo: { in: references },
    },
    select: { id: true, transactionNo: true, formValues: true, grossAmount: true },
    orderBy: { id: 'asc' },
  });
  const billingInvoices = await db.billingInvoice.findMany({
    where: { companyId, branchUnitId: receipt.branchUnitId, deletedAt: null, status: BillingInvoiceStatus.POSTED, transactionNo: { in: references } },
    select: { id: true, transactionNo: true, grossAmount: true },
    orderBy: { id: 'asc' },
  });
  if (!invoices.length && !billingInvoices.length) return;
  // The SI already deducted CWT (AR is net of it), so the collection must not withhold it again.
  for (const invoice of invoices) {
    if (salesInvoiceCwtAmount(invoice.formValues) <= 0) continue;
    const withheld = currentDetails.find(
      (detail) => detail.referenceNo === invoice.transactionNo && (Number(detail.cwtPercent ?? 0) > 0 || Number(detail.ewtAmount ?? 0) > 0),
    );
    if (withheld) {
      throw new BadRequestException(
        `CWT is already recorded on Sales Invoice ${invoice.transactionNo}; remove the CWT code from this Collection Receipt line.`,
      );
    }
  }
  for (const invoice of invoices) {
    await db.$queryRaw(Prisma.sql`SELECT "id" FROM "sales_invoices" WHERE "id" = ${invoice.id} FOR UPDATE`);
  }
  for (const invoice of billingInvoices) {
    await db.$queryRaw(Prisma.sql`SELECT "id" FROM "billing_invoices" WHERE "id" = ${invoice.id} FOR UPDATE`);
  }
  const posted = await db.collectionReceipt.findMany({
    where: {
      companyId,
      branchUnitId: receipt.branchUnitId,
      deletedAt: null,
      status: CollectionReceiptStatus.POSTED,
      id: { not: receiptId },
      details: { some: { referenceNo: { in: [...invoices, ...billingInvoices].map((invoice) => invoice.transactionNo) } } },
    },
    select: { details: { select: { referenceNo: true, grossAmount: true } } },
  });
  // Official, Acknowledgement and Provisional Receipts share the Sales Invoice balance with Collection Receipts.
  const otherReceipts = await findSalesInvoiceOtherReceiptCollections(
    db,
    companyId,
    receipt.branchUnitId,
    invoices.map((invoice) => invoice.transactionNo),
  );
  const collectedFor = (transactionNo: string) =>
    [...posted.flatMap((other) => other.details), ...currentDetails]
      .filter((detail) => detail.referenceNo === transactionNo)
      .reduce((sum, detail) => sum.plus(detail.grossAmount), new Prisma.Decimal(0));
  for (const invoice of invoices) {
    if (
      collectedFor(invoice.transactionNo)
        .plus(otherReceipts.get(invoice.transactionNo) ?? 0)
        .gt(receivableAmount(invoice))
    ) {
      throw new BadRequestException(`Collection exceeds the unpaid balance of Sales Invoice ${invoice.transactionNo}.`);
    }
  }
  for (const invoice of billingInvoices) {
    if (collectedFor(invoice.transactionNo).gt(invoice.grossAmount)) {
      throw new BadRequestException(`Collection exceeds the unpaid balance of Billing Invoice ${invoice.transactionNo}.`);
    }
  }
}
