import { matchBankStatementDeposits } from './bank-reconciliation-matching';

describe('bank statement deposit matching', () => {
  const deposits = [
    { id: '1', depositNo: 'BD000001', depositSlipNo: 'SLIP-101', amount: 20000, date: '2026-12-21' },
    { id: '2', depositNo: 'BD000002', depositSlipNo: 'SLIP-102', amount: 20000, date: '2026-12-21' },
  ];

  it('clears only a unique reference and amount despite repeated amounts', () => {
    expect(matchBankStatementDeposits([{ row: 2, date: '2026-12-21', reference: 'SLIP-101', debit: 0, credit: 20000 }], deposits)).toEqual([
      { row: 2, status: 'CLEARED', depositId: '1' },
    ]);
  });

  it('requires review when multiple statement lines or deposits point to the same source', () => {
    const line = { row: 2, date: '2026-12-21', reference: 'SLIP-101', debit: 0, credit: 20000 };
    expect(matchBankStatementDeposits([line, { ...line, row: 3 }], deposits).map((match) => match.status)).toEqual(['REVIEW', 'REVIEW']);
    expect(
      matchBankStatementDeposits([line], [...deposits, { id: '3', depositNo: 'BD000003', depositSlipNo: 'SLIP-101', amount: 20000, date: '2026-12-21' }])[0]
        .status,
    ).toBe('REVIEW');
  });

  it('suggests a unique amount-and-date candidate without a reference but does not clear it', () => {
    expect(matchBankStatementDeposits([{ row: 2, date: '2026-12-23', reference: '', debit: 0, credit: 20000 }], [deposits[0]])).toEqual([
      { row: 2, status: 'REVIEW', depositId: null, suggestedDepositId: '1' },
    ]);
  });

  it('leaves amount-only deposits unmatched when the dates are more than three days apart', () => {
    expect(
      matchBankStatementDeposits(
        [
          { row: 2, date: '2026-12-21', reference: 'SLIP-101', debit: 20000, credit: 0 },
          { row: 3, date: '2026-12-25', reference: '', debit: 0, credit: 20000 },
        ],
        [deposits[0]],
      ).map((match) => match.status),
    ).toEqual(['UNSUPPORTED', 'UNMATCHED']);
  });

  it('keeps ambiguous when multiple deposits have the same amount near the statement date', () => {
    const match = matchBankStatementDeposits([{ row: 2, date: '2026-12-21', reference: '', debit: 0, credit: 20000 }], deposits)[0];
    expect(match.status).toBe('REVIEW');
    expect(match.suggestedDepositId).toBeUndefined();
  });
});
