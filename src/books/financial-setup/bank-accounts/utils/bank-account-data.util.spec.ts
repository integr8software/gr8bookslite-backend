import { BankAccountType } from '#gr8neo/prisma/books';
import { validateBankInput } from './bank-account-data.util';

const bank = (seriesStart: string, seriesDigits: number) =>
  ({ bankName: 'PNB', accountType: BankAccountType.CURRENT, seriesStart, seriesEnd: '2000000500', seriesDigits }) as Parameters<typeof validateBankInput>[0];

describe('validateBankInput series digits', () => {
  it('accepts digits from the Series Start length to 20', () => {
    expect(() => validateBankInput(bank('2000000401', 10))).not.toThrow();
    expect(() => validateBankInput(bank('99576', 6))).not.toThrow();
  });

  it('rejects a booklet count or too few digits', () => {
    expect(() => validateBankInput(bank('2000000401', 100))).toThrow('Series digits must be from 10 to 20 (Series Start has 10 digits).');
    expect(() => validateBankInput(bank('2000000401', 6))).toThrow('Series digits must be from 10 to 20');
  });
});
