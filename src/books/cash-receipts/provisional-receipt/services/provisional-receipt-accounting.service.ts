import { BadRequestException, Injectable } from '@nestjs/common';
import type { ProvisionalReceiptDetails } from '#gr8neo/prisma/books';
import type { ProvisionalReceiptDetailDto } from '../dto/provisional-receipt-detail.dto';
import type { ProvisionalReceiptJournalEntryDto } from '../dto/provisional-receipt-journal-entry.dto';
import type { ProvisionalReceiptJournalEntry } from '../types/provisional-receipt-with-details.type';
import { amountsMatch, getJournalEntryTotals, getProvisionalReceiptDetailTotals } from '../utils/provisional-receipt-totals.util';

const ProvisionalReceiptReferenceType = 'PVR';

@Injectable()
export class ProvisionalReceiptAccountingService {
  validateSubmittedPayload({
    currencyCode,
    details,
    exchangeRate,
    grossAmount,
    journalEntries,
  }: {
    currencyCode: string;
    details: ProvisionalReceiptDetailDto[];
    exchangeRate: number;
    grossAmount: number;
    journalEntries: ProvisionalReceiptJournalEntryDto[];
  }) {
    this.validateDetailRows(details);
    this.validateJournalRows(journalEntries, currencyCode, exchangeRate);

    const detailTotals = getProvisionalReceiptDetailTotals(details);
    const journalTotals = getJournalEntryTotals(journalEntries);

    if (!amountsMatch(detailTotals.grossAmount, grossAmount)) {
      throw new BadRequestException('Item gross amount total must match receipt gross amount.');
    }

    if (!amountsMatch(journalTotals.debit, journalTotals.credit)) {
      throw new BadRequestException('Journal entry debit and credit totals must balance.');
    }
  }

  validatePersistedPayload({
    currencyCode,
    details,
    exchangeRate,
    grossAmount,
    journalEntries,
  }: {
    currencyCode: string;
    details: ProvisionalReceiptDetails[];
    exchangeRate: number;
    grossAmount: number;
    journalEntries: ProvisionalReceiptJournalEntry[];
  }) {
    if (details.length === 0) {
      throw new BadRequestException('Add at least one Provisional Receipt item before posting.');
    }

    if (journalEntries.length < 2) {
      throw new BadRequestException('Add at least two journal entry rows before posting.');
    }

    const journalTotals = getJournalEntryTotals(journalEntries);
    const detailGrossAmount = details.reduce((total, detail) => total + Number(detail.grossAmount), 0);
    if (!amountsMatch(detailGrossAmount, grossAmount)) {
      throw new BadRequestException('Item gross amount total must match receipt gross amount.');
    }

    for (const detail of details) {
      if (!detail.description.trim()) {
        throw new BadRequestException('Item description is required before posting.');
      }
      if (Math.abs(Number(detail.grossAmount)) <= 0) {
        throw new BadRequestException('Item gross amount must be non-zero before posting.');
      }
    }

    for (const entry of journalEntries) {
      if (entry.currencyCode.trim().toUpperCase() !== currencyCode) {
        throw new BadRequestException('Journal currency must match the receipt currency.');
      }
      if (!amountsMatch(Number(entry.exchangeRate), exchangeRate)) {
        throw new BadRequestException('Journal exchange rate must match the receipt exchange rate.');
      }
      if (entry.referenceType !== ProvisionalReceiptReferenceType) {
        throw new BadRequestException('Provisional receipt journal rows must use referenceType PVR.');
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

    if (!amountsMatch(journalTotals.debit, journalTotals.credit)) {
      throw new BadRequestException('Journal entry debit and credit totals must balance before posting.');
    }
  }

  private validateDetailRows(details: ProvisionalReceiptDetailDto[]) {
    if (details.length === 0) {
      throw new BadRequestException('Add at least one Provisional Receipt item.');
    }

    for (const detail of details) {
      if (!detail.description.trim()) {
        throw new BadRequestException(`Item line ${detail.lineNumber} description is required.`);
      }

      if (Math.abs(Number(detail.grossAmount || 0)) <= 0) {
        throw new BadRequestException(`Item line ${detail.lineNumber} gross amount must be non-zero.`);
      }
    }
  }

  private validateJournalRows(journalEntries: ProvisionalReceiptJournalEntryDto[], currencyCode: string, exchangeRate: number) {
    if (journalEntries.length < 2) {
      throw new BadRequestException('Add at least two journal entry rows.');
    }

    for (const entry of journalEntries) {
      if (entry.referenceType && entry.referenceType !== ProvisionalReceiptReferenceType) {
        throw new BadRequestException('Provisional receipt journal rows must use referenceType PVR.');
      }

      const debit = Number(entry.debit || 0);
      const credit = Number(entry.credit || 0);

      if (debit > 0 && credit > 0) {
        throw new BadRequestException(`Journal line ${entry.lineNumber} cannot have both debit and credit.`);
      }

      if (debit <= 0 && credit <= 0) {
        throw new BadRequestException(`Journal line ${entry.lineNumber} must have either debit or credit.`);
      }

      if (entry.currencyCode.trim().toUpperCase() !== currencyCode) {
        throw new BadRequestException(`Journal line ${entry.lineNumber} currency must match the receipt currency.`);
      }

      if (!amountsMatch(Number(entry.exchangeRate), exchangeRate)) {
        throw new BadRequestException(`Journal line ${entry.lineNumber} exchange rate must match the receipt exchange rate.`);
      }
    }
  }
}
