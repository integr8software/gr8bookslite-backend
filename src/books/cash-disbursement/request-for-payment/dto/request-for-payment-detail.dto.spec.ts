import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateRequestForPaymentDto } from './create-request-for-payment.dto';

describe('RequestForPaymentDetailDto', () => {
  it('accepts the typed source line id but rejects client-supplied Copy From snapshots', async () => {
    const input = {
      documentDate: '2026-10-27',
      dateNeeded: '2026-10-28',
      details: [{ purchaseOrderEntryId: '34', amount: 75 }],
    };
    const validDto = plainToInstance(CreateRequestForPaymentDto, input);
    expect(await validate(validDto, { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);

    // The generic source module / record / line identity is no longer part of the contract.
    const legacyDto = plainToInstance(CreateRequestForPaymentDto, {
      ...input,
      details: [{ sourceModule: 'PO', sourceRecordId: '12', sourceDetailId: '34', amount: 75 }],
    });
    const legacyErrors = await validate(legacyDto, { whitelist: true, forbidNonWhitelisted: true });
    expect(legacyErrors[0]?.children?.[0]?.children?.map((error) => error.property)).toEqual(
      expect.arrayContaining(['sourceModule', 'sourceRecordId', 'sourceDetailId']),
    );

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

  it('accepts the line supplier, disbursement type and tax references but rejects server-calculated VAT amounts', async () => {
    const input = {
      documentDate: '2026-11-25',
      dateNeeded: '2026-11-26',
      details: [
        {
          amount: 1120,
          partyId: '3',
          supplierCode: 'SUP-001',
          supplierName: 'Supplier',
          disbursementTypeId: '7',
          disbursementType: 'Office Supplies',
          vatTypeId: 2,
          vatType: 'V3',
          atcTreatment: 'Inclusive',
          atcId: 9,
          atcCode: 'WC 158',
        },
      ],
    };
    expect(await validate(plainToInstance(CreateRequestForPaymentDto, input), { whitelist: true, forbidNonWhitelisted: true })).toEqual([]);

    const spoofedDto = plainToInstance(CreateRequestForPaymentDto, {
      ...input,
      details: [{ ...input.details[0], vatAmount: 0, netOfVatAmount: 1120, vatPercent: 0, atcPercent: 5 }],
    });
    const errors = await validate(spoofedDto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors[0]?.children?.[0]?.children?.map((error) => error.property)).toEqual(
      expect.arrayContaining(['vatAmount', 'netOfVatAmount', 'vatPercent', 'atcPercent']),
    );
  });
});
