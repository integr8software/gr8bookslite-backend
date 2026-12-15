import { OfficialReceiptAccountingService } from './official-receipt-accounting.service';

describe('OfficialReceiptAccountingService persisted posting validation', () => {
  const service = new OfficialReceiptAccountingService();
  const createPayload = () => ({
    currencyCode: 'PHP',
    details: [{ description: 'Collection', grossAmount: 500 }],
    exchangeRate: 1,
    grossAmount: 500,
    journalEntries: [
      { currencyCode: 'PHP', exchangeRate: 1, referenceType: 'OR', debit: 500, credit: 0 },
      { currencyCode: 'PHP', exchangeRate: 1, referenceType: 'OR', debit: 0, credit: 500 },
    ],
  });
  const validate = (payload: ReturnType<typeof createPayload>) =>
    service.validatePersistedPayload(payload as unknown as Parameters<typeof service.validatePersistedPayload>[0]);

  it('accepts persisted details and balanced journal rows matching the receipt', () => {
    expect(() => validate(createPayload())).not.toThrow();
  });

  it('rejects a persisted item total different from the receipt gross amount', () => {
    const payload = createPayload();
    payload.grossAmount = 499;
    expect(() => validate(payload)).toThrow('Item gross amount total must match receipt gross amount.');
  });

  it('rejects a persisted item without a description', () => {
    const payload = createPayload();
    payload.details[0].description = '  ';
    expect(() => validate(payload)).toThrow('Item description is required before posting.');
  });

  it('rejects a persisted journal row in a different currency', () => {
    const payload = createPayload();
    payload.journalEntries[0].currencyCode = 'USD';
    expect(() => validate(payload)).toThrow('Journal currency must match the receipt currency.');
  });

  it('rejects a persisted journal row with a different exchange rate', () => {
    const payload = createPayload();
    payload.journalEntries[0].exchangeRate = 2;
    expect(() => validate(payload)).toThrow('Journal exchange rate must match the receipt exchange rate.');
  });
});
