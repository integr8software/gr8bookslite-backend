import { selectCashReceiptDebit } from './bank-deposit-eligibility';
import { BankDepositService } from '../bank-deposit.service';
import { ChartAccountStatus } from '#gr8neo/prisma/books';

describe('bank deposit receipt eligibility', () => {
  const cash = new Set(['10']);
  const line = (accountId: bigint, debit: number, credit = 0) => ({ accountId, debit, credit });

  it('accepts one cash-on-hand debit from a posted receipt journal', () => {
    expect(selectCashReceiptDebit([line(10n, 500), line(30n, 0, 500)], cash)).toEqual({ accountId: 10n, amount: 500 });
  });

  it('excludes a receipt posted directly to bank or another noncash account', () => {
    expect(selectCashReceiptDebit([line(20n, 500), line(30n, 0, 500)], cash)).toBeNull();
  });

  it('excludes ambiguous split cash and net credit journals', () => {
    expect(selectCashReceiptDebit([line(10n, 300), line(10n, 200)], cash)).toBeNull();
    expect(selectCashReceiptDebit([line(10n, 500, 100)], cash)).toBeNull();
  });

  it('uses the standard company Cash on Hand group when no BM mapping row exists', async () => {
    const service = new BankDepositService({} as never, {} as never);
    const db = {
      companyAccountMapping: { findUnique: jest.fn().mockResolvedValue(null) },
      chartAccount: {
        findUnique: jest.fn().mockResolvedValue({ id: 10n }),
        findMany: jest.fn().mockResolvedValue([
          { id: 10n, parentAccountId: null, isPostingAccount: false, status: ChartAccountStatus.ACTIVE },
          { id: 11n, parentAccountId: 10n, isPostingAccount: true, status: ChartAccountStatus.ACTIVE },
        ]),
      },
    };
    const ids = await (service as unknown as { cashAccountIds(db: unknown, companyId: number): Promise<Set<string>> }).cashAccountIds(db, 1);
    expect(ids).toEqual(new Set(['11']));
    expect(db.chartAccount.findUnique).toHaveBeenCalledWith({
      where: { companyId_accountCode: { companyId: 1, accountCode: '1010101000' } },
      select: { id: true },
    });
  });
});
