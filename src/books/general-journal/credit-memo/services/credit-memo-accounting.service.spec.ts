import { BadRequestException } from '@nestjs/common';
import { CreditMemoAccountingService } from './credit-memo-accounting.service';
import type { CreditMemoLineDto } from '../dto/credit-memo-line.dto';

describe('CreditMemoAccountingService', () => {
  const service = new CreditMemoAccountingService();

  function createLine(lineNumber: number, debit: number, credit: number): CreditMemoLineDto {
    return {
      accountCode: '100' + lineNumber,
      accountTitle: 'Account ' + lineNumber,
      credit,
      debit,
      lineNumber,
    };
  }

  it('accepts balanced debit and credit lines with valid currency and exchange rate', () => {
    const result = service.validateSubmittedPayload({
      currencyCode: 'PHP',
      exchangeRate: 1,
      lines: [createLine(1, 500, 0), createLine(2, 0, 500)],
    });

    expect(result).toEqual({ totalCredit: 500, totalDebit: 500 });
  });

  it('rejects unbalanced debit and credit totals', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 1,
        lines: [createLine(1, 500, 0), createLine(2, 0, 450)],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects fewer than two lines', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 1,
        lines: [createLine(1, 500, 0)],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects duplicate line numbers', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 1,
        lines: [createLine(1, 500, 0), createLine(1, 0, 500)],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects line with both debit and credit', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 1,
        lines: [createLine(1, 500, 10), createLine(2, 0, 490)],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects line with neither debit nor credit', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 1,
        lines: [createLine(1, 0, 0), createLine(2, 0, 500)],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects invalid currency code or invalid exchange rate', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: '   ',
        exchangeRate: 1,
        lines: [createLine(1, 500, 0), createLine(2, 0, 500)],
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 0,
        lines: [createLine(1, 500, 0), createLine(2, 0, 500)],
      }),
    ).toThrow(BadRequestException);
  });
});
