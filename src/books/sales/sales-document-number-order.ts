import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';

/**
 * SI / DR number order = date order = FIFO order (2026-11-26).
 * - FIFO order: document date (calendar day), then official number (natural order), then record id.
 * - An official number may not be issued to a document dated before the latest numbered document of the series.
 * - Editing the date of a numbered document keeps it between the dates of its previous and next numbers.
 * Number issuing itself is unchanged: one series per branch, numbers never reused.
 */

export type NumberedDocumentKind = 'SI' | 'DR';

type NumberedDocument = { id: bigint; documentDate: Date; transactionNo?: string | null; temporaryId?: string | null };

const numberCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Natural number order: SI-0009 < SI-0010, SI-9 < SI-10. */
export function compareTransactionNumbers(left: string, right: string) {
  return numberCollator.compare(left, right);
}

/** Official numbers only: temporary (TMP-) numbers and DR numbers still equal to their temporaryId do not count. */
export function isOfficialNumber(document: Pick<NumberedDocument, 'transactionNo' | 'temporaryId'>) {
  const number = document.transactionNo?.trim() ?? '';
  return Boolean(number) && !number.includes('TMP-') && number !== (document.temporaryId ?? undefined);
}

function day(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** FIFO order for SI and DR: day, then official number (natural), then id. */
export function compareNumberedDocuments(left: NumberedDocument, right: NumberedDocument) {
  const leftDay = day(left.documentDate);
  const rightDay = day(right.documentDate);
  if (leftDay !== rightDay) return leftDay < rightDay ? -1 : 1;
  if (isOfficialNumber(left) && isOfficialNumber(right)) {
    const byNumber = compareTransactionNumbers(left.transactionNo as string, right.transactionNo as string);
    if (byNumber !== 0) return byNumber;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

const SalesInvoiceUnissuedStatuses = ['Draft', 'Active'];

/**
 * Documents in the branch series that hold an official number. Cancelled ones count (the number stays used).
 * SI: MANUAL-mode drafts with a typed number do not count until they are issued (status not Draft/Active).
 * DR: status is ignored, because an edited posted DR returns to Draft but keeps its number.
 */
export async function numberedDocuments(
  db: Prisma.TransactionClient,
  input: { kind: NumberedDocumentKind; companyId: number; branchUnitId: number; excludeId?: bigint },
): Promise<(NumberedDocument & { transactionNo: string })[]> {
  const exclude = input.excludeId ? { id: { not: input.excludeId } } : {};
  if (input.kind === 'SI') {
    const invoices = await db.salesInvoice.findMany({
      where: {
        companyId: input.companyId,
        branchUnitId: input.branchUnitId,
        deletedAt: null,
        status: { notIn: SalesInvoiceUnissuedStatuses },
        NOT: { transactionNo: { contains: 'TMP-' } },
        ...exclude,
      },
      select: { id: true, transactionNo: true, invoiceDate: true },
    });
    return invoices.map((invoice) => ({ id: invoice.id, transactionNo: invoice.transactionNo, documentDate: invoice.invoiceDate }));
  }
  const receipts = await db.deliveryReceipt.findMany({
    where: {
      companyId: input.companyId,
      branchUnitId: input.branchUnitId,
      deletedAt: null,
      NOT: { transactionNo: { contains: 'TMP-' } },
      ...exclude,
    },
    select: { id: true, transactionNo: true, temporaryId: true, documentDate: true },
  });
  return receipts
    .filter((receipt) => isOfficialNumber(receipt))
    .map((receipt) => ({ id: receipt.id, transactionNo: receipt.transactionNo, temporaryId: receipt.temporaryId, documentDate: receipt.documentDate }));
}

const Labels: Record<NumberedDocumentKind, { short: string; long: string }> = {
  SI: { short: 'SI', long: 'Sales Invoice' },
  DR: { short: 'DR', long: 'Delivery Receipt' },
};

/** Blocks issuing an official number to a document dated before the latest numbered document of the series. */
export async function assertNotBackdated(
  db: Prisma.TransactionClient,
  input: { kind: NumberedDocumentKind; companyId: number; branchUnitId: number; recordId?: bigint; documentDate: Date },
) {
  const documents = await numberedDocuments(db, { ...input, excludeId: input.recordId });
  const latest = documents.reduce<(typeof documents)[number] | undefined>((current, document) => {
    if (!current) return document;
    const byDay = day(document.documentDate).localeCompare(day(current.documentDate));
    return byDay > 0 || (byDay === 0 && compareTransactionNumbers(document.transactionNo, current.transactionNo) > 0) ? document : current;
  }, undefined);
  if (latest && day(input.documentDate) < day(latest.documentDate)) {
    const label = Labels[input.kind];
    throw new BadRequestException(
      `${label.short} date cannot be earlier than the last posted ${label.long} ${latest.transactionNo} (${day(latest.documentDate)}).`,
    );
  }
}

/** A numbered document whose date is edited must stay between the dates of its previous and next numbers. */
export async function assertDateWithinNumberNeighbors(
  db: Prisma.TransactionClient,
  input: { kind: NumberedDocumentKind; companyId: number; branchUnitId: number; recordId: bigint; transactionNo: string; documentDate: Date },
) {
  const documents = await numberedDocuments(db, { ...input, excludeId: input.recordId });
  const label = Labels[input.kind].short;
  const target = day(input.documentDate);
  let previous: (typeof documents)[number] | undefined;
  let next: (typeof documents)[number] | undefined;
  for (const document of documents) {
    const order = compareTransactionNumbers(document.transactionNo, input.transactionNo);
    if (order < 0 && (!previous || compareTransactionNumbers(document.transactionNo, previous.transactionNo) > 0)) previous = document;
    if (order > 0 && (!next || compareTransactionNumbers(document.transactionNo, next.transactionNo) < 0)) next = document;
  }
  if (previous && target < day(previous.documentDate)) {
    throw new BadRequestException(`${label} date must be on or after ${previous.transactionNo} (${day(previous.documentDate)}).`);
  }
  if (next && target > day(next.documentDate)) {
    throw new BadRequestException(`${label} date must be on or before ${next.transactionNo} (${day(next.documentDate)}).`);
  }
}
