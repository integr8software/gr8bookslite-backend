import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';

export const SalesInvoiceJournalReferenceType = 'SI';
const JournalEntryNumberAdvisoryLockNamespace = 7085;

type SalesInvoiceAccountEntry = { accountCode: string; accountTitle: string; debit: number; credit: number };

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function money(value: unknown) {
  const parsed = typeof value === 'number' ? value : Number(typeof value === 'string' ? value.replaceAll(',', '') : NaN);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

/** Accounting entry lines with an amount, from the Sales Invoice form values. */
export function readSalesInvoiceAccountEntries(formValues: unknown): SalesInvoiceAccountEntry[] {
  const entries = object(formValues).accountEntries;
  return (Array.isArray(entries) ? entries : [])
    .map(object)
    .map((entry) => ({ accountCode: text(entry.accountCode), accountTitle: text(entry.accountTitle), debit: money(entry.debit), credit: money(entry.credit) }))
    .filter((entry) => entry.debit > 0 || entry.credit > 0);
}

function invoiceHasAmount(formValues: unknown) {
  const lines = object(formValues).lineItems;
  return (Array.isArray(lines) ? lines : []).map(object).some((line) => money(line.price) * money(line.quantity) > 0);
}

/** Blocks posting unless the accounting entries exist, all have account codes and debits equal credits. */
export function assertSalesInvoiceEntriesBalanced(formValues: unknown) {
  const entries = readSalesInvoiceAccountEntries(formValues);
  if (entries.length === 0) {
    if (invoiceHasAmount(formValues)) throw new BadRequestException('Add the accounting entries before posting the Sales Invoice.');
    return;
  }
  if (entries.some((entry) => !entry.accountCode)) {
    throw new BadRequestException('Select an account code for every accounting entry with an amount.');
  }
  const debit = Math.round(entries.reduce((sum, entry) => sum + entry.debit, 0) * 100);
  const credit = Math.round(entries.reduce((sum, entry) => sum + entry.credit, 0) * 100);
  if (debit !== credit) {
    throw new BadRequestException(`Accounting entries are not balanced: debit ${(debit / 100).toFixed(2)}, credit ${(credit / 100).toFixed(2)}.`);
  }
}

export function salesInvoiceJournalStatus(status: string) {
  if (status === 'Approved' || status === 'Posted' || status === 'Closed') return 'Posted';
  if (status === 'For Approval' || status === 'Pending') return 'For Approval';
  if (status === 'Cancelled') return 'Cancelled';
  if (status === 'Disapproved') return 'Disapproved';
  return 'Draft';
}

/** Replaces the Sales Invoice journal (header + details) from its accounting entries. */
export async function syncSalesInvoiceJournal(
  tx: Prisma.TransactionClient,
  input: {
    companyId: number;
    branchUnitId: number;
    invoiceId: bigint;
    referenceNo: string;
    status: string;
    invoiceDate: Date;
    currencyCode: string;
    exchangeRate: Prisma.Decimal | number;
    formValues: unknown;
  },
) {
  await tx.journalEntryHeader.deleteMany({
    where: { companyId: input.companyId, referenceType: SalesInvoiceJournalReferenceType, referenceId: input.invoiceId },
  });
  const entries = readSalesInvoiceAccountEntries(input.formValues);
  if (entries.length === 0) return;

  const codes = [...new Set(entries.map((entry) => entry.accountCode).filter(Boolean))];
  const accounts = codes.length
    ? await tx.chartAccount.findMany({
        where: { companyId: input.companyId, accountCode: { in: codes }, deletedAt: null },
        select: { id: true, accountCode: true, accountTitle: true },
      })
    : [];
  const byCode = new Map(accounts.map((account) => [account.accountCode, account]));
  const missing = codes.find((code) => !byCode.has(code));
  if (missing && salesInvoiceJournalStatus(input.status) !== 'Draft') throw new BadRequestException(`Account ${missing} was not found.`);

  const values = object(input.formValues);
  const partyCode = text(values.vceCode) || text(values.billToCode) || null;
  const partyName = text(values.vceName) || text(values.billToName) || null;
  const remarks = text(values.remarks).slice(0, 500) || null;
  const totalDebit = Math.round(entries.reduce((sum, entry) => sum + entry.debit, 0) * 100) / 100;
  const totalCredit = Math.round(entries.reduce((sum, entry) => sum + entry.credit, 0) * 100) / 100;

  const lockKey = (BigInt(JournalEntryNumberAdvisoryLockNamespace) << 32n) + BigInt(input.companyId);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;
  const latest = await tx.journalEntryHeader.aggregate({ where: { companyId: input.companyId }, _max: { jeno: true } });
  const jeno = (latest._max.jeno ?? 0n) + 1n;

  await tx.journalEntryHeader.create({
    data: {
      companyId: input.companyId,
      branchUnitId: input.branchUnitId,
      jeno,
      referenceType: SalesInvoiceJournalReferenceType,
      referenceId: input.invoiceId,
      referenceNo: input.referenceNo,
      transactionDate: input.invoiceDate,
      currencyCode: input.currencyCode || 'PHP',
      exchangeRate: input.exchangeRate,
      remarks,
      status: salesInvoiceJournalStatus(input.status),
      totalDebit,
      totalCredit,
      details: {
        create: entries.map((entry, index) => {
          const account = byCode.get(entry.accountCode);
          return {
            lineNumber: index + 1,
            accountId: account?.id ?? null,
            accountCodeSnapshot: (account?.accountCode ?? entry.accountCode).slice(0, 20),
            accountTitleSnapshot: (account?.accountTitle ?? entry.accountTitle).slice(0, 250),
            debit: entry.debit,
            credit: entry.credit,
            refNo: input.referenceNo,
            partyCodeSnapshot: partyCode,
            partyNameSnapshot: partyName,
            particulars: remarks,
          };
        }),
      },
    },
  });
}

/** Status-only change (approval, void, reactivate); also follows a newly issued SI No. */
export async function setSalesInvoiceJournalStatus(tx: Prisma.TransactionClient, companyId: number, invoiceId: bigint, status: string, referenceNo?: string) {
  await tx.journalEntryHeader.updateMany({
    where: { companyId, referenceType: SalesInvoiceJournalReferenceType, referenceId: invoiceId },
    data: { status: salesInvoiceJournalStatus(status), ...(referenceNo ? { referenceNo } : {}) },
  });
  if (referenceNo) {
    const headers = await tx.journalEntryHeader.findMany({
      where: { companyId, referenceType: SalesInvoiceJournalReferenceType, referenceId: invoiceId },
      select: { jeno: true },
    });
    if (headers.length) {
      await tx.journalEntryDetail.updateMany({ where: { companyId, jeno: { in: headers.map((header) => header.jeno) } }, data: { refNo: referenceNo } });
    }
  }
}
