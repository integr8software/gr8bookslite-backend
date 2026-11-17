import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AccountsPayableVoucherDetailsDto } from './accounts-payable-voucher-details.dto';

const validLine = {
  lineNumber: 1,
  expenseAccountCode: '2010001002',
  expenseType: 'Accounts Payable - Others',
  currencyCode: 'PHP',
  exchangeRate: 1,
  amount: 40000,
  netAmount: 40000,
  vatPercent: 0,
  vatAmount: 0,
  atc: 'W1202',
  atcTreatment: 'Inclusive',
  atcPercent: 10,
  atcAmount: 4000,
  totalAmountDue: 36000,
};

async function invalidProperties(input: Record<string, unknown>) {
  const errors = await validate(plainToInstance(AccountsPayableVoucherDetailsDto, input));
  return errors.map((error) => error.property);
}

describe('AccountsPayableVoucherDetailsDto', () => {
  it('accepts tax percentages from 0 to 100', async () => {
    expect(await invalidProperties(validLine)).toEqual([]);
    expect(await invalidProperties({ ...validLine, atcPercent: 100, vatPercent: 100 })).toEqual([]);
  });

  // Regression: a line saved with EWT code "W1202 (10%)" carried atcPercent 1202,
  // producing EWT amounts larger than the invoice and an unbalanced voucher.
  it('rejects EWT and VAT percentages above 100', async () => {
    expect(await invalidProperties({ ...validLine, atcPercent: 1202 })).toEqual(['atcPercent']);
    expect(await invalidProperties({ ...validLine, vatPercent: 112 })).toEqual(['vatPercent']);
  });
});
