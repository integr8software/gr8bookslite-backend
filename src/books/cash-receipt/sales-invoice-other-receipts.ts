import { AcknowledgementReceiptStatus, OfficialReceiptStatus, Prisma, ProvisionalReceiptStatus } from '#gr8neo/prisma/books';

/** Receipts besides the Collection Receipt that can collect a Sales Invoice: SQ > SO > DR > SI > OR/AR/PR. */
export type SalesInvoiceOtherReceiptKind = 'OR' | 'AR' | 'PVR';

type ReceiptDb = Pick<Prisma.TransactionClient, 'officialReceipt' | 'acknowledgementReceipt' | 'provisionalReceipt'>;

/**
 * Gross amount collected per Sales Invoice number by Official, Acknowledgement and Provisional Receipt details.
 * Draft, For Approval and Posted receipts count, so an open receipt holds its amount and two receipts cannot take the same
 * balance. Disapproved, Cancelled and deleted receipts do not count.
 */
export async function findSalesInvoiceOtherReceiptCollections(
  db: ReceiptDb,
  companyId: number,
  branchUnitId: number,
  invoiceNos: string[],
  exclude?: { kind: SalesInvoiceOtherReceiptKind; id: bigint },
) {
  const collected = new Map<string, number>();
  if (!invoiceNos.length) return collected;
  const details = { some: { referenceNo: { in: invoiceNos } } };
  const select = { details: { select: { referenceNo: true, grossAmount: true } } } as const;
  const notExcluded = (kind: SalesInvoiceOtherReceiptKind) => (exclude?.kind === kind ? { id: { not: exclude.id } } : {});
  const [officialReceipts, acknowledgementReceipts, provisionalReceipts] = await Promise.all([
    db.officialReceipt.findMany({
      where: {
        companyId,
        branchUnitId,
        deletedAt: null,
        status: { notIn: [OfficialReceiptStatus.DISAPPROVED, OfficialReceiptStatus.CANCELLED] },
        details,
        ...notExcluded('OR'),
      },
      select,
    }),
    db.acknowledgementReceipt.findMany({
      where: {
        companyId,
        branchUnitId,
        deletedAt: null,
        status: { notIn: [AcknowledgementReceiptStatus.DISAPPROVED, AcknowledgementReceiptStatus.CANCELLED] },
        details,
        ...notExcluded('AR'),
      },
      select,
    }),
    db.provisionalReceipt.findMany({
      where: {
        companyId,
        branchUnitId,
        deletedAt: null,
        status: { notIn: [ProvisionalReceiptStatus.DISAPPROVED, ProvisionalReceiptStatus.CANCELLED] },
        details,
        ...notExcluded('PVR'),
      },
      select,
    }),
  ]);
  const cents = new Map<string, number>();
  for (const receipt of [...officialReceipts, ...acknowledgementReceipts, ...provisionalReceipts])
    for (const detail of receipt.details) {
      if (!detail.referenceNo || !invoiceNos.includes(detail.referenceNo)) continue;
      cents.set(detail.referenceNo, (cents.get(detail.referenceNo) ?? 0) + Math.round(Number(detail.grossAmount) * 100));
    }
  for (const [no, value] of cents) collected.set(no, value / 100);
  return collected;
}
