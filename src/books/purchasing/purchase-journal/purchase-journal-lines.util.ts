import { BadRequestException } from '@nestjs/common';
import { PurchaseJournalStatus } from '#gr8neo/prisma/books';
import type { PurchaseJournalLineDto } from './dto/purchase-journal-line.dto';

export function roundCurrency(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function purchaseJournalLineHasData(line: PurchaseJournalLineDto) {
  return Boolean(line.accountCode?.trim() || line.particulars?.trim() || Number(line.debit) > 0 || Number(line.credit) > 0);
}

export function getPurchaseJournalTotals(lines: Array<Pick<PurchaseJournalLineDto, 'debit' | 'credit'>>) {
  const debit = roundCurrency(lines.reduce((total, line) => total + Number(line.debit || 0), 0));
  const credit = roundCurrency(lines.reduce((total, line) => total + Number(line.credit || 0), 0));
  return { debit, credit, difference: roundCurrency(debit - credit) };
}

/**
 * Drops blank rows and enforces line rules. Drafts only need each kept line to
 * name an account; submissions also need one-sided amounts and a balanced entry.
 */
export function validatePurchaseJournalLines(lines: PurchaseJournalLineDto[], { isDraft }: { isDraft: boolean }) {
  const filled = lines.filter(purchaseJournalLineHasData);

  filled.forEach((line, index) => {
    if (!line.accountCode?.trim()) {
      throw new BadRequestException(`Select an account for entry line ${index + 1}.`);
    }
    if (Number(line.debit) > 0 && Number(line.credit) > 0) {
      throw new BadRequestException(`Entry line ${index + 1} cannot have both a debit and a credit.`);
    }
  });

  if (isDraft) return filled;

  if (filled.length < 2) {
    throw new BadRequestException('Add at least one debit and one credit entry.');
  }
  filled.forEach((line, index) => {
    if (!(Number(line.debit) > 0) && !(Number(line.credit) > 0)) {
      throw new BadRequestException(`Enter a debit or credit amount for entry line ${index + 1}.`);
    }
  });

  const totals = getPurchaseJournalTotals(filled);
  if (totals.debit <= 0) {
    throw new BadRequestException('Purchase journal total must be greater than zero.');
  }
  if (totals.difference !== 0) {
    throw new BadRequestException(`Entries are out of balance by ${Math.abs(totals.difference).toFixed(2)}.`);
  }

  return filled;
}

export const PurchaseJournalEditableStatuses: readonly PurchaseJournalStatus[] = [
  PurchaseJournalStatus.DRAFT,
  PurchaseJournalStatus.FOR_APPROVAL,
  PurchaseJournalStatus.DISAPPROVED,
];

const AllowedStatusTransitions: Record<PurchaseJournalStatus, readonly PurchaseJournalStatus[]> = {
  [PurchaseJournalStatus.DRAFT]: [PurchaseJournalStatus.CANCELLED],
  [PurchaseJournalStatus.FOR_APPROVAL]: [PurchaseJournalStatus.POSTED, PurchaseJournalStatus.DISAPPROVED, PurchaseJournalStatus.CANCELLED],
  [PurchaseJournalStatus.POSTED]: [PurchaseJournalStatus.CANCELLED],
  [PurchaseJournalStatus.DISAPPROVED]: [PurchaseJournalStatus.CANCELLED],
  [PurchaseJournalStatus.CANCELLED]: [],
};

export function assertPurchaseJournalStatusTransition(from: PurchaseJournalStatus, to: PurchaseJournalStatus) {
  if (!AllowedStatusTransitions[from].includes(to)) {
    throw new BadRequestException(`Cannot change a ${from} purchase journal to ${to}.`);
  }
}
