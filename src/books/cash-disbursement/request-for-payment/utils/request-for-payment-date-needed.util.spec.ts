import {
  isDateNeededBeforeDocumentDate,
  parseRequestForPaymentDateNeeded,
  toManilaDateTimeValue,
  toManilaDateValue,
} from './request-for-payment-date-needed.util';

describe('request-for-payment-date-needed.util', () => {
  it('reads a date-only value as 00:00 Manila time', () => {
    expect(parseRequestForPaymentDateNeeded('2026-11-25').toISOString()).toBe('2026-11-24T16:00:00.000Z');
  });

  it('keeps an ISO date and time as sent', () => {
    expect(parseRequestForPaymentDateNeeded('2026-11-25T09:30:00.000Z').toISOString()).toBe('2026-11-25T09:30:00.000Z');
  });

  it('rejects an invalid value', () => {
    expect(() => parseRequestForPaymentDateNeeded('not-a-date')).toThrow('Date Needed must be a valid date and time.');
  });

  it('gives the Manila calendar date', () => {
    expect(toManilaDateValue(new Date('2026-11-24T23:00:00.000Z'))).toBe('2026-11-25');
  });

  it('accepts an early-morning time on the RFP Date', () => {
    // 07:00 Manila on 25 Nov is 23:00 UTC on 24 Nov.
    expect(isDateNeededBeforeDocumentDate(new Date('2026-11-24T23:00:00.000Z'), new Date('2026-11-25T00:00:00.000Z'))).toBe(false);
  });

  it('rejects a time on the day before the RFP Date', () => {
    expect(isDateNeededBeforeDocumentDate(new Date('2026-11-24T15:59:00.000Z'), new Date('2026-11-25T00:00:00.000Z'))).toBe(true);
  });
});

describe('toManilaDateTimeValue', () => {
  it('prints the Manila date and 24-hour time', () => {
    expect(toManilaDateTimeValue(new Date('2026-11-25T09:00:00.000Z'))).toBe('2026-11-25 17:00');
  });
});
