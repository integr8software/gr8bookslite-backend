import { BadRequestException } from '@nestjs/common';
import { CollectionReceiptStatus, Prisma } from '#gr8neo/prisma/books';

function receivableAmount(invoice: { formValues: Prisma.JsonValue; grossAmount: Prisma.Decimal }) {
  const values = invoice.formValues;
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
    where: { companyId, branchUnitId: receipt.branchUnitId, deletedAt: null, status: { in: ['Approved', 'Posted'] }, transactionNo: { in: references } },
    select: { id: true, transactionNo: true, formValues: true, grossAmount: true },
    orderBy: { id: 'asc' },
  });
  if (!invoices.length) return;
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
  const posted = await db.collectionReceipt.findMany({
    where: {
      companyId,
      branchUnitId: receipt.branchUnitId,
      deletedAt: null,
      status: CollectionReceiptStatus.POSTED,
      id: { not: receiptId },
      details: { some: { referenceNo: { in: invoices.map((invoice) => invoice.transactionNo) } } },
    },
    select: { details: { select: { referenceNo: true, grossAmount: true } } },
  });
  for (const invoice of invoices) {
    const total = [...posted.flatMap((other) => other.details), ...currentDetails]
      .filter((detail) => detail.referenceNo === invoice.transactionNo)
      .reduce((sum, detail) => sum.plus(detail.grossAmount), new Prisma.Decimal(0));
    if (total.gt(receivableAmount(invoice))) {
      throw new BadRequestException(`Collection exceeds the unpaid balance of Sales Invoice ${invoice.transactionNo}.`);
    }
  }
}
