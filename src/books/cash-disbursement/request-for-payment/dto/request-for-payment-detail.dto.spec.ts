import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateRequestForPaymentDto } from './create-request-for-payment.dto';

describe('RequestForPaymentDetailDto', () => {
  it('accepts source identity but rejects client-supplied Copy From snapshots', async () => {
    const input = {
      documentDate: '2026-10-27',
      dateNeeded: '2026-10-28',
      details: [{ sourceModule: 'PO', sourceRecordId: '12', sourceDetailId: '34', amount: 75 }],
    };
    const validDto = plainToInstance(CreateRequestForPaymentDto, input);
    expect(await validate(validDto, { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);

    const spoofedDto = plainToInstance(CreateRequestForPaymentDto, {
      ...input,
      details: [
        {
          ...input.details[0],
          sourceTransactionNoSnapshot: 'PO-FAKE',
          sourcePartyCodeSnapshot: 'SUP-FAKE',
          sourcePartyNameSnapshot: 'Fake Supplier',
          sourceCurrencyCodeSnapshot: 'USD',
          sourceAmountSnapshot: 1000000,
        },
      ],
    });
    const errors = await validate(spoofedDto, { whitelist: true, forbidNonWhitelisted: true });

    expect(errors[0]?.children?.[0]?.children?.map((error) => error.property)).toEqual(
      expect.arrayContaining([
        'sourceTransactionNoSnapshot',
        'sourcePartyCodeSnapshot',
        'sourcePartyNameSnapshot',
        'sourceCurrencyCodeSnapshot',
        'sourceAmountSnapshot',
      ]),
    );
  });
});
