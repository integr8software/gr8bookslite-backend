import { validate } from 'class-validator';
import { BankAccountType } from '#gr8neo/prisma/books';
import { CreateBankAccountDto } from './create-bank-account.dto';
import { validateBankInput } from '../utils/bank-account-data.util';

describe('CreateBankAccountDto account type', () => {
  it.each([BankAccountType.TIME_DEPOSIT, BankAccountType.CREDIT_CARD])('accepts %s', async (accountType) => {
    const dto = Object.assign(new CreateBankAccountDto(), {
      bankName: 'Test Bank',
      accountType,
      seriesStart: '1',
      seriesEnd: '999',
      seriesDigits: 3,
    });

    const errors = await validate(dto);

    expect(errors.find((error) => error.property === 'accountType')).toBeUndefined();
  });

  it('rejects unsupported account types', async () => {
    const dto = Object.assign(new CreateBankAccountDto(), {
      bankName: 'Test Bank',
      accountType: 'Investment',
      seriesStart: '1',
      seriesEnd: '999',
      seriesDigits: 3,
    });

    const errors = await validate(dto);

    expect(errors.find((error) => error.property === 'accountType')?.constraints).toHaveProperty('isEnum');
  });

  it('accepts blank or zero series bounds for imports while create still requires a start', async () => {
    const dto = Object.assign(new CreateBankAccountDto(), {
      bankName: 'Test Bank',
      accountType: BankAccountType.CHECKING,
      seriesStart: '',
      seriesEnd: '0',
      seriesDigits: 1,
    });

    const errors = await validate(dto);
    expect(errors.find((error) => error.property === 'seriesStart' || error.property === 'seriesEnd')).toBeUndefined();
    expect(() => validateBankInput(dto, { allowBlankSeries: true })).not.toThrow();
    expect(() => validateBankInput(dto)).toThrow('Series start is required.');
  });
});
