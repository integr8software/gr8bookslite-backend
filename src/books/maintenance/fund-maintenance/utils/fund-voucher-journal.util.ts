import { BadRequestException } from '@nestjs/common';
import { Prisma, TaxPostingEvent } from '#gr8neo/prisma/books';
import { allocateJournalEntryNumber } from '../../../../common/utils/journal-entry-number.util';
import { TaxModuleCode } from '../../../tax/tax.service';
import { FundVoucherJournalReferenceType, PostedJournalStatus } from './fund-opening-settlement.util';

/**
 * Fluctuating fund Release Cash journal (decision 2026-12-01). The expense, input VAT and withholding are posted when the
 * cash leaves the fund, and the fund account is credited with the cash paid out:
 *   Dr expense (net of VAT, or gross when there is no VAT)   Dr input VAT
 *   Cr expanded withholding tax payable                      Cr fund account (net payable)
 * The fund account is credited once for the whole voucher (sum of the lines' net payable), on the header's center.
 * The replenishment later only restores the fund (Dr fund account, Cr cash/bank), so nothing is recognized twice.
 */

export const CancelledJournalStatus = 'Cancelled';

export type FundVoucherJournalAccount = { id: bigint; accountCode: string; accountTitle: string };

export type FundVoucherJournalDetail = {
  lineNumber: number;
  grossAmount: Prisma.Decimal | number;
  netOfVatAmount: Prisma.Decimal | number;
  vatAmount: Prisma.Decimal | number;
  atcAmount: Prisma.Decimal | number;
  netPayableAmount: Prisma.Decimal | number;
  disbursementAccountId: bigint | null;
  vatTypeId: number | null;
  atcId: number | null;
  particulars: string | null;
  partyCodeSnapshot: string | null;
  partyNameSnapshot: string | null;
  responsibilityCenterId: bigint | null;
  responsibilityCenterSnapshot: string | null;
};

export type FundVoucherJournalLine = {
  account: FundVoucherJournalAccount;
  debitCents: number;
  creditCents: number;
  particulars: string | null;
  partyCode: string | null;
  partyName: string | null;
  responsibilityCenterId: bigint | null;
  responsibilityCenterSnapshot: string | null;
};

export type FundVoucherJournalAccounts = {
  fundAccount: FundVoucherJournalAccount;
  expenseAccounts: Map<string, FundVoucherJournalAccount>;
  taxAccounts: Map<number, FundVoucherJournalAccount>;
};

const toCents = (value: Prisma.Decimal | number) => Math.round(Number(value) * 100);

/** Pure: builds the balanced release journal lines of a voucher, or throws when an account is missing or a line does not balance. */
export function buildFundVoucherJournalLines(
  label: string,
  voucher: {
    transactionNo: string;
    remarks: string | null;
    custodianCode: string | null;
    custodianName: string | null;
    responsibilityCenterId: bigint | null;
    responsibilityCenterSnapshot: string | null;
  },
  details: FundVoucherJournalDetail[],
  accounts: FundVoucherJournalAccounts,
): FundVoucherJournalLine[] {
  const lines: FundVoucherJournalLine[] = [];
  let fundCents = 0;
  for (const detail of details) {
    const where = `${label} ${voucher.transactionNo} line ${detail.lineNumber}`;
    const vatCents = toCents(detail.vatAmount);
    const atcCents = toCents(detail.atcAmount);
    const expenseCents = vatCents > 0 ? toCents(detail.netOfVatAmount) : toCents(detail.grossAmount);
    const lineFundCents = toCents(detail.netPayableAmount);
    if (expenseCents + vatCents !== atcCents + lineFundCents) {
      throw new BadRequestException(`${where} does not balance: expense and VAT must equal withholding plus the cash released.`);
    }
    if (lineFundCents <= 0) continue;
    fundCents += lineFundCents;

    const particulars = detail.particulars?.trim() || voucher.remarks?.trim() || null;
    const supplier = { partyCode: detail.partyCodeSnapshot, partyName: detail.partyNameSnapshot };
    const rc = { responsibilityCenterId: detail.responsibilityCenterId, responsibilityCenterSnapshot: detail.responsibilityCenterSnapshot };

    if (expenseCents > 0) {
      const expense = detail.disbursementAccountId ? accounts.expenseAccounts.get(detail.disbursementAccountId.toString()) : undefined;
      if (!expense) throw new BadRequestException(`${where} has no expense account: select a disbursement type before releasing.`);
      lines.push({ account: expense, debitCents: expenseCents, creditCents: 0, particulars, ...supplier, ...rc });
    }
    if (vatCents > 0) {
      const vat = detail.vatTypeId !== null ? accounts.taxAccounts.get(detail.vatTypeId) : undefined;
      if (!vat) throw new BadRequestException(`${where} has VAT but its VAT type has no default account in Tax Maintenance.`);
      lines.push({ account: vat, debitCents: vatCents, creditCents: 0, particulars, ...supplier, ...rc });
    }
    if (atcCents > 0) {
      const ewt = detail.atcId !== null ? accounts.taxAccounts.get(detail.atcId) : undefined;
      if (!ewt) throw new BadRequestException(`${where} has withholding but its ATC has no default account in Tax Maintenance.`);
      lines.push({ account: ewt, debitCents: 0, creditCents: atcCents, particulars, ...supplier, ...rc });
    }
  }
  if (!lines.length) throw new BadRequestException(`${label} ${voucher.transactionNo} has no amount to post.`);
  lines.push({
    account: accounts.fundAccount,
    debitCents: 0,
    creditCents: fundCents,
    particulars: voucher.remarks?.trim() || null,
    partyCode: voucher.custodianCode,
    partyName: voucher.custodianName,
    responsibilityCenterId: voucher.responsibilityCenterId,
    responsibilityCenterSnapshot: voucher.responsibilityCenterSnapshot,
  });
  return lines;
}

/** Default account of a tax, as Tax Maintenance shows it: the first active recognition posting rule's company mapping. */
async function resolveTaxAccounts(tx: Prisma.TransactionClient, companyId: number, taxIds: number[]): Promise<Map<number, FundVoucherJournalAccount>> {
  if (!taxIds.length) return new Map();
  const taxes = await tx.tax.findMany({
    where: { id: { in: taxIds } },
    select: {
      id: true,
      postingRules: {
        where: { isActive: true, postingEvent: TaxPostingEvent.RECOGNITION },
        orderBy: [{ transactionScope: 'asc' }, { priority: 'asc' }, { accountRole: 'asc' }],
        select: { accountRole: true },
        take: 1,
      },
    },
  });
  const roles = [...new Set(taxes.flatMap((tax) => tax.postingRules.map((rule) => rule.accountRole)))];
  const mappings = roles.length
    ? await tx.companyAccountMapping.findMany({
        where: { companyId, moduleCode: TaxModuleCode, accountRole: { in: roles } },
        select: { accountRole: true, chartAccount: { select: { id: true, accountCode: true, accountTitle: true } } },
      })
    : [];
  const byRole = new Map(mappings.map((mapping) => [mapping.accountRole, mapping.chartAccount]));
  const result = new Map<number, FundVoucherJournalAccount>();
  for (const tax of taxes) {
    const account = tax.postingRules[0] ? byRole.get(tax.postingRules[0].accountRole) : undefined;
    if (account) result.set(tax.id, account);
  }
  return result;
}

export type PostFundVoucherReleaseJournalInput = {
  companyId: number;
  branchUnitId: number | null;
  label: 'PCV' | 'RF';
  referenceType: FundVoucherJournalReferenceType;
  voucherId: bigint;
  transactionNo: string;
  currencyCode: string;
  exchangeRate: Prisma.Decimal | number;
  releasedAt: Date;
  remarks: string | null;
  custodianCode: string | null;
  custodianName: string | null;
  responsibilityCenterId: bigint | null;
  responsibilityCenterSnapshot: string | null;
  fundAccount: FundVoucherJournalAccount;
  details: FundVoucherJournalDetail[];
};

/**
 * Posts the release journal inside the release transaction, so the cash movement and the journal commit together.
 * A journal left Cancelled by an earlier Undo Release is replaced (the table holds one journal per document).
 */
export async function postFundVoucherReleaseJournal(tx: Prisma.TransactionClient, input: PostFundVoucherReleaseJournalInput) {
  if (!input.branchUnitId) throw new BadRequestException(`${input.label} ${input.transactionNo} has no branch, so its release cannot be posted.`);
  const expenseIds = [...new Set(input.details.flatMap((detail) => (detail.disbursementAccountId ? [detail.disbursementAccountId] : [])))];
  const taxIds = [...new Set(input.details.flatMap((detail) => [detail.vatTypeId, detail.atcId]).filter((id): id is number => id !== null))];
  const expenseAccounts: FundVoucherJournalAccount[] = expenseIds.length
    ? await tx.chartAccount.findMany({ where: { id: { in: expenseIds } }, select: { id: true, accountCode: true, accountTitle: true } })
    : [];
  const taxAccounts = await resolveTaxAccounts(tx, input.companyId, taxIds);
  const lines = buildFundVoucherJournalLines(input.label, input, input.details, {
    fundAccount: input.fundAccount,
    expenseAccounts: new Map(expenseAccounts.map((account) => [account.id.toString(), account] as const)),
    taxAccounts,
  });

  const reference = { companyId: input.companyId, referenceType: input.referenceType, referenceId: input.voucherId };
  const existing = await tx.journalEntryHeader.findFirst({ where: reference, select: { status: true } });
  if (existing?.status === PostedJournalStatus) throw new BadRequestException(`${input.label} ${input.transactionNo} is already posted.`);
  await tx.journalEntryHeader.deleteMany({ where: { ...reference, status: CancelledJournalStatus } });

  const total = new Prisma.Decimal(lines.reduce((sum, line) => sum + line.debitCents, 0)).div(100);
  await tx.journalEntryHeader.create({
    data: {
      ...reference,
      jeno: await allocateJournalEntryNumber(tx, input.companyId),
      branchUnitId: input.branchUnitId,
      referenceNo: input.transactionNo,
      transactionDate: input.releasedAt,
      currencyCode: input.currencyCode,
      exchangeRate: new Prisma.Decimal(String(input.exchangeRate)),
      remarks: input.remarks,
      status: PostedJournalStatus,
      totalDebit: total,
      totalCredit: total,
      details: {
        create: lines.map((line, index) => ({
          lineNumber: index + 1,
          accountId: line.account.id,
          accountCodeSnapshot: line.account.accountCode,
          accountTitleSnapshot: line.account.accountTitle,
          particulars: line.particulars,
          debit: new Prisma.Decimal(line.debitCents).div(100),
          credit: new Prisma.Decimal(line.creditCents).div(100),
          partyCodeSnapshot: line.partyCode,
          partyNameSnapshot: line.partyName,
          responsibilityCenterId: line.responsibilityCenterId,
          responsibilityCenterSnapshot: line.responsibilityCenterSnapshot,
          refNo: input.transactionNo,
        })),
      },
    },
  });
}

/** Undo Release of a fluctuating voucher: its posted journal is cancelled (CV/DV convention), never deleted. */
export async function cancelFundVoucherReleaseJournal(
  tx: Prisma.TransactionClient,
  companyId: number,
  referenceType: FundVoucherJournalReferenceType,
  voucherId: bigint,
) {
  await tx.journalEntryHeader.updateMany({
    where: { companyId, referenceType, referenceId: voucherId, status: PostedJournalStatus },
    data: { status: CancelledJournalStatus },
  });
}
