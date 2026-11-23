import { BadRequestException } from '@nestjs/common';
import { PurchaseJournalStatus } from '#gr8neo/prisma/books';
import type { PurchaseJournalLineDto } from './dto/purchase-journal-line.dto';
import { assertPurchaseJournalStatusTransition, getPurchaseJournalTotals, validatePurchaseJournalLines } from './purchase-journal-lines.util';

function line(overrides: Partial<PurchaseJournalLineDto>): PurchaseJournalLineDto {
  return { accountCode: '', debit: 0, credit: 0, ...overrides };
}

describe('purchase journal line rules', () => {
  const balanced = [line({ accountCode: '6100', debit: 1000 }), line({ accountCode: '1410', debit: 120 }), line({ accountCode: '2100', credit: 1120 })];

  it('drops blank rows and accepts a balanced submission', () => {
    const result = validatePurchaseJournalLines([...balanced, line({})], { isDraft: false });
    expect(result).toHaveLength(3);
    expect(getPurchaseJournalTotals(result)).toEqual({ debit: 1120, credit: 1120, difference: 0 });
  });

  it('rejects an unbalanced submission', () => {
    const lines = [line({ accountCode: '6100', debit: 100 }), line({ accountCode: '2100', credit: 90 })];
    expect(() => validatePurchaseJournalLines(lines, { isDraft: false })).toThrow('Entries are out of balance by 10.00.');
  });

  it('rejects a line with both debit and credit, even for drafts', () => {
    expect(() => validatePurchaseJournalLines([line({ accountCode: '6100', debit: 1, credit: 1 })], { isDraft: true })).toThrow(BadRequestException);
  });

  it('rejects amount lines without an account', () => {
    expect(() => validatePurchaseJournalLines([line({ debit: 50 })], { isDraft: true })).toThrow('Select an account for entry line 1.');
  });

  it('allows unbalanced drafts', () => {
    expect(validatePurchaseJournalLines([line({ accountCode: '6100', debit: 100 })], { isDraft: true })).toHaveLength(1);
  });

  it('avoids floating point drift in totals', () => {
    const lines = [line({ accountCode: 'A', debit: 0.1 }), line({ accountCode: 'B', debit: 0.2 }), line({ accountCode: 'C', credit: 0.3 })];
    expect(() => validatePurchaseJournalLines(lines, { isDraft: false })).not.toThrow();
  });

  it('enforces status transitions', () => {
    expect(() => assertPurchaseJournalStatusTransition(PurchaseJournalStatus.FOR_APPROVAL, PurchaseJournalStatus.POSTED)).not.toThrow();
    expect(() => assertPurchaseJournalStatusTransition(PurchaseJournalStatus.DRAFT, PurchaseJournalStatus.POSTED)).toThrow(BadRequestException);
    expect(() => assertPurchaseJournalStatusTransition(PurchaseJournalStatus.CANCELLED, PurchaseJournalStatus.POSTED)).toThrow(BadRequestException);
  });
});
