import { BadRequestException, Injectable } from '@nestjs/common';
import type { DisbursementVoucherDetail } from '#gr8neo/prisma/books';
import type { DisbursementVoucherDetailDto } from '../dto/disbursement-voucher-detail.dto';
import type { JournalEntryDto } from '../dto/journal-entry.dto';
import type { DisbursementVoucherJournalEntry } from '../types/disbursement-voucher-with-details.type';
import { amountsMatch, getDisbursementVoucherDetailTotals, getJournalEntryTotals, roundCurrency } from '../utils/disbursement-voucher-totals.util';

export const DisbursementVoucherReferenceType: string = 'DV';

@Injectable()
export class DisbursementVoucherAccountingService {
  validateSubmittedPayload({
    currencyCode,
    details,
    exchangeRate,
    journalEntries,
    voucherAmount,
  }: {
    currencyCode: string;
    details: DisbursementVoucherDetailDto[];
    exchangeRate: number;
    journalEntries?: JournalEntryDto[];
    voucherAmount: number;
  }) {
    this.validateDetailRows(details);

    if (journalEntries && journalEntries.length > 0) {
      this.validateJournalRows(journalEntries, currencyCode, exchangeRate);
      const journalTotals = getJournalEntryTotals(journalEntries);

      if (!amountsMatch(journalTotals.debit, journalTotals.credit)) {
        throw new BadRequestException('Journal entry debit and credit totals must balance.');
      }
    }

    // The UI submits the generated VAT, EWT, and settlement rows together with
    // the user-entered expense rows. Those rows are accounting counterparts,
    // not additional voucher detail amounts, so exclude them from this check.
    const detailTotals = getDisbursementVoucherDetailTotals(details.filter(isSourceDetailRow));
    const expectedAmount = detailTotals.netPayableAmount > 0 ? detailTotals.netPayableAmount : detailTotals.grossAmount;

    if (expectedAmount > 0 && !amountsMatch(expectedAmount, voucherAmount)) {
      throw new BadRequestException('Detail total amount must match voucher amount.');
    }

    return {
      detailGrossAmount: detailTotals.grossAmount,
      detailDisburseAmount: detailTotals.netPayableAmount,
      totalCredit: journalEntries ? getJournalEntryTotals(journalEntries).credit : 0,
      totalDebit: journalEntries ? getJournalEntryTotals(journalEntries).debit : 0,
    };
  }

  validatePersistedPayload({
    amount,
    details,
    journalEntries,
  }: {
    amount: number;
    details: DisbursementVoucherDetail[];
    journalEntries: DisbursementVoucherJournalEntry[];
  }) {
    const sourceDetails = details.filter(isPersistedSourceDetailRow);

    if (sourceDetails.length === 0) {
      throw new BadRequestException('Add at least one Disbursement Voucher detail row before approval.');
    }

    if (amount <= 0) {
      throw new BadRequestException('Disbursement Voucher amount must be non-zero before approval.');
    }

    for (const detail of sourceDetails) {
      if (!detail.accountId && !detail.accountCodeSnapshot.trim()) {
        throw new BadRequestException('Detail row account is required before approval.');
      }

      if (!detail.accountTitleSnapshot.trim()) {
        throw new BadRequestException('Detail row account title is required before approval.');
      }

      const debit = Number(detail.debit);
      const gross = Number(detail.grossAmount);
      const disburse = Number(detail.netPayableAmount);

      if (Math.abs(debit) <= 0 && Math.abs(gross) <= 0 && Math.abs(disburse) <= 0) {
        throw new BadRequestException('Detail row amount must be non-zero before approval.');
      }
    }

    if (journalEntries && journalEntries.length > 0) {
      if (journalEntries.length < 2) {
        throw new BadRequestException('Add at least two journal entry rows before approval.');
      }

      const totalDebit = roundCurrency(journalEntries.reduce((sum, entry) => sum + Number(entry.debit), 0));
      const totalCredit = roundCurrency(journalEntries.reduce((sum, entry) => sum + Number(entry.credit), 0));

      for (const entry of journalEntries) {
        if (entry.referenceType !== DisbursementVoucherReferenceType) {
          throw new BadRequestException(`Disbursement Voucher journal rows must use referenceType ${DisbursementVoucherReferenceType}.`);
        }

        const debit = Number(entry.debit);
        const credit = Number(entry.credit);

        if (debit > 0 && credit > 0) {
          throw new BadRequestException('Journal entry debit and credit cannot both be positive.');
        }

        if (debit <= 0 && credit <= 0) {
          throw new BadRequestException('Journal entry must have either debit or credit.');
        }
      }

      if (!amountsMatch(totalDebit, totalCredit)) {
        throw new BadRequestException('Journal entry debit and credit totals must balance before approval.');
      }
    }
  }

  private validateDetailRows(details: DisbursementVoucherDetailDto[]) {
    const sourceDetails = details.filter(isSourceDetailRow);

    if (sourceDetails.length === 0) {
      throw new BadRequestException('Add at least one Disbursement Voucher detail row.');
    }

    for (const detail of sourceDetails) {
      if (!detail.accountId?.trim() && !detail.accountCode?.trim()) {
        throw new BadRequestException(`Detail line ${detail.lineNumber} account is required.`);
      }

      if (!detail.accountTitle?.trim()) {
        throw new BadRequestException(`Detail line ${detail.lineNumber} account title is required.`);
      }

      const amountVal = Number(detail.debit ?? detail.grossAmount ?? detail.netPayableAmount ?? 0);
      if (Math.abs(amountVal) <= 0) {
        throw new BadRequestException(`Detail line ${detail.lineNumber} amount must be non-zero.`);
      }
    }
  }

  private validateJournalRows(journalEntries: JournalEntryDto[], currencyCode: string, exchangeRate: number) {
    if (journalEntries.length < 2) {
      throw new BadRequestException('Add at least two journal entry rows when providing accounting entries.');
    }

    for (const entry of journalEntries) {
      if (entry.referenceType && entry.referenceType !== DisbursementVoucherReferenceType) {
        throw new BadRequestException(`Disbursement Voucher journal rows must use referenceType ${DisbursementVoucherReferenceType}.`);
      }

      const debit = Number(entry.debit || 0);
      const credit = Number(entry.credit || 0);

      if (debit > 0 && credit > 0) {
        throw new BadRequestException(`Journal line ${entry.lineNumber} cannot have both debit and credit.`);
      }

      if (debit <= 0 && credit <= 0) {
        throw new BadRequestException(`Journal line ${entry.lineNumber} must have either debit or credit.`);
      }

      if (entry.currencyCode && entry.currencyCode.trim().toUpperCase() !== currencyCode) {
        throw new BadRequestException(`Journal line ${entry.lineNumber} currency must match the voucher currency.`);
      }

      if (entry.exchangeRate && !amountsMatch(Number(entry.exchangeRate), exchangeRate)) {
        throw new BadRequestException(`Journal line ${entry.lineNumber} exchange rate must match the voucher exchange rate.`);
      }
    }
  }
}

export function isSourceDetailRow(detail: DisbursementVoucherDetailDto): boolean {
  const generatedId = detail.id?.toLowerCase() ?? '';
  const accountTitle = detail.accountTitle?.trim().toLowerCase() ?? '';
  const debit = Number(detail.debit ?? 0);
  const credit = Number(detail.credit ?? 0);

  if (generatedId.startsWith('auto-')) {
    return false;
  }

  // Keep compatibility with older clients that did not send the generated row ID.
  if (isGeneratedAccountTitle(accountTitle)) {
    return false;
  }

  // Cash/bank settlement rows are credit-only generated rows.
  if (credit > 0 && debit <= 0) {
    return false;
  }

  return true;
}

function isPersistedSourceDetailRow(detail: DisbursementVoucherDetail): boolean {
  const accountTitle = detail.accountTitleSnapshot.trim().toLowerCase();
  const debit = Number(detail.debit);
  const credit = Number(detail.credit);

  if (isGeneratedAccountTitle(accountTitle)) {
    return false;
  }

  if (credit > 0 && debit <= 0) {
    return false;
  }

  return true;
}

function isGeneratedAccountTitle(accountTitle: string): boolean {
  return (
    accountTitle === 'input vat' ||
    accountTitle === 'expanded withholding tax' ||
    accountTitle === 'cash on hand' ||
    accountTitle === 'cash in bank' ||
    accountTitle.startsWith('cash in bank - ') ||
    accountTitle === 'check cashvoucher clearing' ||
    accountTitle === 'online payment clearing'
  );
}
