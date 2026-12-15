import { Prisma } from '#gr8neo/prisma/books';
import {
  buildFundVoucherJournalLines,
  cancelFundVoucherReleaseJournal,
  type FundVoucherJournalDetail,
  postFundVoucherReleaseJournal,
} from './fund-voucher-journal.util';

const fundAccount = { id: 100n, accountCode: '1010103', accountTitle: 'Petty Cash Fund' };
const expense = { id: 200n, accountCode: '5010201', accountTitle: 'Office Supplies' };
const inputVat = { id: 300n, accountCode: '1060101', accountTitle: 'Input VAT' };
const ewt = { id: 400n, accountCode: '2010202', accountTitle: 'EWT Payable' };
const voucher = {
  transactionNo: 'PCV-1',
  remarks: 'Supplies',
  custodianCode: 'EMP-1',
  custodianName: 'Custodian',
  responsibilityCenterId: 9n,
  responsibilityCenterSnapshot: 'Fund Center',
};
const accounts = {
  fundAccount,
  expenseAccounts: new Map([['200', expense]]),
  taxAccounts: new Map([
    [7, inputVat],
    [8, ewt],
  ]),
};

function detail(overrides: Partial<FundVoucherJournalDetail> = {}): FundVoucherJournalDetail {
  return {
    lineNumber: 1,
    grossAmount: 2000,
    netOfVatAmount: 2000,
    vatAmount: 0,
    atcAmount: 0,
    netPayableAmount: 2000,
    disbursementAccountId: 200n,
    vatTypeId: null,
    atcId: null,
    particulars: null,
    partyCodeSnapshot: 'SUP-1',
    partyNameSnapshot: 'Supplier',
    responsibilityCenterId: 5n,
    responsibilityCenterSnapshot: 'Admin',
    ...overrides,
  };
}

const summarize = (lines: ReturnType<typeof buildFundVoucherJournalLines>) =>
  lines.map((line) => [line.account.accountCode, line.debitCents / 100, line.creditCents / 100]);

describe('buildFundVoucherJournalLines (fluctuating Release Cash, decision 2026-12-01)', () => {
  it('posts Dr expense / Cr fund for a voucher without tax (PHP 2,000 example)', () => {
    expect(summarize(buildFundVoucherJournalLines('PCV', voucher, [detail()], accounts))).toEqual([
      ['5010201', 2000, 0],
      ['1010103', 0, 2000],
    ]);
  });

  it('posts net of VAT to expense, VAT to input VAT, withholding to EWT payable and the cash paid to the fund', () => {
    const line = detail({ grossAmount: 1120, netOfVatAmount: 1000, vatAmount: 120, atcAmount: 10, netPayableAmount: 1110, vatTypeId: 7, atcId: 8 });
    expect(summarize(buildFundVoucherJournalLines('PCV', voucher, [line], accounts))).toEqual([
      ['5010201', 1000, 0],
      ['1060101', 120, 0],
      ['2010202', 0, 10],
      ['1010103', 0, 1110],
    ]);
  });

  it('keeps the supplier on expense lines and the custodian on the fund line', () => {
    const lines = buildFundVoucherJournalLines('PCV', voucher, [detail()], accounts);
    expect(lines[0]).toEqual(expect.objectContaining({ partyCode: 'SUP-1', responsibilityCenterId: 5n, particulars: 'Supplies' }));
    expect(lines[1]).toEqual(expect.objectContaining({ partyCode: 'EMP-1', partyName: 'Custodian' }));
  });

  it('credits the fund account once for the whole voucher, on the header center', () => {
    const second = detail({ lineNumber: 2, grossAmount: 3000, netOfVatAmount: 3000, netPayableAmount: 3000, responsibilityCenterId: 6n });
    const lines = buildFundVoucherJournalLines('PCV', voucher, [detail(), second], accounts);
    expect(summarize(lines)).toEqual([
      ['5010201', 2000, 0],
      ['5010201', 3000, 0],
      ['1010103', 0, 5000],
    ]);
    expect(lines[2]).toEqual(expect.objectContaining({ particulars: 'Supplies', responsibilityCenterId: 9n, responsibilityCenterSnapshot: 'Fund Center' }));
  });

  it('rejects a line that does not balance instead of posting a guessed amount', () => {
    expect(() => buildFundVoucherJournalLines('PCV', voucher, [detail({ netPayableAmount: 1990 })], accounts)).toThrow('does not balance');
  });

  it('rejects a line whose expense account or tax account is missing', () => {
    expect(() => buildFundVoucherJournalLines('RF', voucher, [detail({ disbursementAccountId: null })], accounts)).toThrow('has no expense account');
    const vatLine = detail({ grossAmount: 1120, netOfVatAmount: 1000, vatAmount: 120, netPayableAmount: 1120, vatTypeId: 99 });
    expect(() => buildFundVoucherJournalLines('RF', voucher, [vatLine], accounts)).toThrow('no default account');
  });

  it('keeps a zero amount zero (no gross fallback) and refuses an empty journal', () => {
    const zero = detail({ grossAmount: 0, netOfVatAmount: 0, netPayableAmount: 0 });
    expect(() => buildFundVoucherJournalLines('PCV', voucher, [zero], accounts)).toThrow('has no amount to post');
  });
});

describe('postFundVoucherReleaseJournal / cancelFundVoucherReleaseJournal', () => {
  function makeTx(existingStatus: string | null) {
    return {
      $executeRaw: jest.fn().mockResolvedValue(1),
      chartAccount: { findMany: jest.fn().mockResolvedValue([expense]) },
      tax: { findMany: jest.fn().mockResolvedValue([]) },
      companyAccountMapping: { findMany: jest.fn().mockResolvedValue([]) },
      journalEntryHeader: {
        findFirst: jest.fn().mockImplementation(({ orderBy }) => Promise.resolve(orderBy ? { jeno: 9n } : existingStatus ? { status: existingStatus } : null)),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
  }
  const input = {
    companyId: 7,
    branchUnitId: 3,
    label: 'PCV' as const,
    referenceType: 'PCV' as const,
    voucherId: 55n,
    transactionNo: 'PCV-1',
    currencyCode: 'PHP',
    exchangeRate: 1,
    releasedAt: new Date('2026-12-01T02:00:00.000Z'),
    remarks: 'Supplies',
    custodianCode: 'EMP-1',
    custodianName: 'Custodian',
    responsibilityCenterId: 9n,
    responsibilityCenterSnapshot: 'Fund Center',
    fundAccount,
    details: [detail()],
  };

  it('replaces a Cancelled journal and creates one Posted, balanced journal dated at the release', async () => {
    const tx = makeTx('Cancelled');
    await postFundVoucherReleaseJournal(tx as unknown as Prisma.TransactionClient, input);

    expect(tx.journalEntryHeader.deleteMany).toHaveBeenCalledWith({ where: { companyId: 7, referenceType: 'PCV', referenceId: 55n, status: 'Cancelled' } });
    const data = tx.journalEntryHeader.create.mock.calls[0][0].data;
    expect(data).toEqual(
      expect.objectContaining({ jeno: 10n, status: 'Posted', referenceType: 'PCV', referenceId: 55n, transactionDate: input.releasedAt, branchUnitId: 3 }),
    );
    expect(Number(data.totalDebit)).toBe(2000);
    expect(Number(data.totalCredit)).toBe(2000);
    expect(data.details.create).toHaveLength(2);
  });

  it('refuses to post twice', async () => {
    const tx = makeTx('Posted');
    await expect(postFundVoucherReleaseJournal(tx as unknown as Prisma.TransactionClient, input)).rejects.toThrow('already posted');
    expect(tx.journalEntryHeader.create).not.toHaveBeenCalled();
  });

  it('requires a branch', async () => {
    const tx = makeTx(null);
    await expect(postFundVoucherReleaseJournal(tx as unknown as Prisma.TransactionClient, { ...input, branchUnitId: null })).rejects.toThrow('has no branch');
  });

  it('Undo Release cancels the posted journal instead of deleting it', async () => {
    const tx = makeTx('Posted');
    await cancelFundVoucherReleaseJournal(tx as unknown as Prisma.TransactionClient, 7, 'RF', 55n);
    expect(tx.journalEntryHeader.updateMany).toHaveBeenCalledWith({
      where: { companyId: 7, referenceType: 'RF', referenceId: 55n, status: 'Posted' },
      data: { status: 'Cancelled' },
    });
  });
});
