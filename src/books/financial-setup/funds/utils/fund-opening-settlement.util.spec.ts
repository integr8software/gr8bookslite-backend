import { FundOpeningItemSource } from '#gr8neo/prisma/books';
import { Prisma } from '#gr8neo/prisma/books';
import {
  assertOpeningSettlementLines,
  assertOpeningSettlementPayment,
  findPostedFundVoucherIds,
  historicalLineAccount,
  isRecognizedSource,
  withExpenseRecognition,
} from './fund-opening-settlement.util';

const sources = [
  { transactionNo: 'PCV000501', openingSource: FundOpeningItemSource.EXTERNAL },
  { transactionNo: 'PCV000044', openingSource: FundOpeningItemSource.APP_VOUCHER },
  { transactionNo: 'PCV000600', openingSource: null },
];
const historical = { reference: 'PCV000501', hasDisbursementType: false, vatAmount: 0, atcAmount: 0 };

describe('assertOpeningSettlementLines (PCR/RFR lines of historical opening vouchers)', () => {
  it('accepts a replenishment of external opening vouchers only, without expense type or tax', () => {
    expect(() => assertOpeningSettlementLines('PCV', [historical], sources)).not.toThrow();
  });

  it('keeps ordinary and adopted app vouchers on their existing accounting', () => {
    const lines = [
      { reference: 'PCV000044', hasDisbursementType: true, vatAmount: 120 },
      { reference: 'PCV000600', hasDisbursementType: true, atcAmount: 10 },
    ];
    expect(() => assertOpeningSettlementLines('PCV', lines, sources)).not.toThrow();
  });

  it.each([
    ['mixed with an ordinary voucher', [historical, { reference: 'PCV000600', hasDisbursementType: true }], 'separate replenishment'],
    ['mixed with a line without a voucher', [historical, { reference: null, hasDisbursementType: true }], 'separate replenishment'],
    ['an expense type (would book the expense again)', [{ ...historical, hasDisbursementType: true }], 'takes no disbursement type'],
    ['VAT (would claim input VAT again)', [{ ...historical, vatAmount: 240 }], 'already booked'],
    ['withholding (would withhold again)', [{ ...historical, atcAmount: 20 }], 'already booked'],
  ])('rejects %s', (_label, lines, message) => {
    expect(() => assertOpeningSettlementLines('RF', lines, sources)).toThrow(message);
  });

  it('charges only external opening voucher lines to the fund account', () => {
    const fund = { fundAccount: { id: 77n, accountCode: '1010101000', accountTitle: 'Petty Cash Fund' } };
    expect(historicalLineAccount({ openingSource: FundOpeningItemSource.EXTERNAL, fund })).toEqual(fund.fundAccount);
    expect(historicalLineAccount({ openingSource: FundOpeningItemSource.APP_VOUCHER, fund })).toBeNull();
    expect(historicalLineAccount({ openingSource: null, fund })).toBeNull();
  });
});

describe('assertOpeningSettlementPayment (CV/DV paying an opening-settlement PCR/RFR)', () => {
  const replenishments = [
    { id: 9n, transactionNo: 'PCR000009', isOpeningSettlement: true, fundAccount: { id: 77n, accountCode: '1010101000' } },
    { id: 10n, transactionNo: 'PCR000010', isOpeningSettlement: false, fundAccount: { id: 77n, accountCode: '1010101000' } },
  ];

  it('accepts a debit to the fund account (by id or code) with no tax, and leaves ordinary replenishments alone', () => {
    const lines = [
      { pettyCashReplenishmentId: '9', accountId: '77' },
      { pettyCashReplenishmentId: '9', accountCode: '1010101000' },
      { pettyCashReplenishmentId: '10', accountId: '600', vatAmount: 120, atcAmount: 10 },
    ];
    expect(() => assertOpeningSettlementPayment('PCR', 'pettyCashReplenishmentId', lines, replenishments)).not.toThrow();
  });

  it.each([
    ['an expense debit', { pettyCashReplenishmentId: '9', accountId: '600' }, 'must debit the fund account'],
    ['VAT', { pettyCashReplenishmentId: '9', accountId: '77', vatAmount: 240 }, 'already booked'],
    ['withholding', { pettyCashReplenishmentId: '9', accountId: '77', atcAmount: 20 }, 'already booked'],
  ])('rejects %s', (_label, line, message) => {
    expect(() => assertOpeningSettlementPayment('PCR', 'pettyCashReplenishmentId', [line], replenishments)).toThrow(message);
  });
});

describe('recognized sources (fluctuating release journal, decision 2026-12-01)', () => {
  const fluctuating = { transactionNo: 'PCV000700', openingSource: null, expenseRecognized: true };
  const ordinary = { transactionNo: 'PCV000600', openingSource: null, expenseRecognized: false };

  it('treats a voucher with a Posted release journal like a historical voucher, whatever the fund method is now', () => {
    expect(isRecognizedSource(fluctuating)).toBe(true);
    expect(isRecognizedSource(ordinary)).toBe(false);
    expect(isRecognizedSource({ openingSource: FundOpeningItemSource.EXTERNAL })).toBe(true);
    expect(isRecognizedSource({ openingSource: FundOpeningItemSource.APP_VOUCHER, expenseRecognized: false })).toBe(false);
    const fund = { fundAccount: { id: 77n, accountCode: '1010101000', accountTitle: 'Petty Cash Fund' } };
    expect(historicalLineAccount({ ...fluctuating, fund })).toEqual(fund.fundAccount);
  });

  it('keeps replenishment all-or-none: posted and not-yet-posted vouchers cannot be mixed', () => {
    const line = { reference: 'PCV000700', hasDisbursementType: false };
    expect(() => assertOpeningSettlementLines('PCV', [line], [fluctuating, ordinary])).not.toThrow();
    expect(() => assertOpeningSettlementLines('PCV', [line, { reference: 'PCV000600', hasDisbursementType: true }], [fluctuating, ordinary])).toThrow(
      'separate replenishment',
    );
    expect(() => assertOpeningSettlementLines('PCV', [{ ...line, vatAmount: 120 }], [fluctuating])).toThrow('already booked');
  });

  it('reads only Posted release journals (a Cancelled one after Undo Release does not count)', async () => {
    const findMany = jest.fn().mockResolvedValue([{ referenceId: 5n }]);
    const client = { journalEntryHeader: { findMany } } as unknown as Prisma.TransactionClient;

    await expect(findPostedFundVoucherIds(client, 'PCV', [5n, 6n])).resolves.toEqual(new Set(['5']));
    expect(findMany).toHaveBeenCalledWith({ where: { referenceType: 'PCV', referenceId: { in: [5n, 6n] }, status: 'Posted' }, select: { referenceId: true } });
    await expect(withExpenseRecognition(client, 'RF', [{ id: 5n }, { id: 6n }])).resolves.toEqual([
      { id: 5n, expenseRecognized: true },
      { id: 6n, expenseRecognized: false },
    ]);
    findMany.mockClear();
    await expect(findPostedFundVoucherIds(client, 'PCV', [])).resolves.toEqual(new Set());
    expect(findMany).not.toHaveBeenCalled();
  });
});
