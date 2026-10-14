import { BadRequestException } from '@nestjs/common';
import { DebitMemoAccountingService } from './debit-memo-accounting.service';
import type { DebitMemoLineDto } from '../dto/debit-memo-line.dto';

describe('DebitMemoAccountingService', () => {
  const service = new DebitMemoAccountingService();

  function createLine(lineNumber: number, debit: number, credit: number): DebitMemoLineDto {
    return {
      accountCode: '200' + lineNumber,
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
      lines: [createLine(1, 800, 0), createLine(2, 0, 800)],
    });

    expect(result).toEqual({ totalCredit: 800, totalDebit: 800 });
  });

  it('rejects unbalanced debit and credit totals', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 1,
        lines: [createLine(1, 800, 0), createLine(2, 0, 750)],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects fewer than two lines', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 1,
        lines: [createLine(1, 800, 0)],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects duplicate line numbers', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 1,
        lines: [createLine(1, 800, 0), createLine(1, 0, 800)],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects line with both debit and credit', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 1,
        lines: [createLine(1, 800, 20), createLine(2, 0, 780)],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects line with neither debit nor credit', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 1,
        lines: [createLine(1, 0, 0), createLine(2, 0, 800)],
      }),
    ).toThrow(BadRequestException);
  });

  it('rejects invalid currency code or invalid exchange rate', () => {
    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: '   ',
        exchangeRate: 1,
        lines: [createLine(1, 800, 0), createLine(2, 0, 800)],
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      service.validateSubmittedPayload({
        currencyCode: 'PHP',
        exchangeRate: 0,
        lines: [createLine(1, 800, 0), createLine(2, 0, 800)],
      }),
    ).toThrow(BadRequestException);
  });
});
