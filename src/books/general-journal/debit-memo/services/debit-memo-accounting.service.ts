import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '#gr8neo/prisma/books';
import type { DebitMemoLineDto } from '../dto/debit-memo-line.dto';
import { amountsMatch, getDebitMemoTotals } from '../utils/debit-memo-totals.util';

@Injectable()
export class DebitMemoAccountingService {
  validateSubmittedPayload({ currencyCode, exchangeRate, lines }: { currencyCode: string; exchangeRate: number; lines: DebitMemoLineDto[] }) {
    this.validateLineCount(lines);
    this.validateLineNumbers(lines);

    for (const line of lines) {
      this.validateLineAmounts(line);
    }

    if (!currencyCode.trim()) {
      throw new BadRequestException('Currency is required.');
    }

    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      throw new BadRequestException('Exchange rate must be greater than zero.');
    }

    const totals = getDebitMemoTotals(lines);

    if (totals.debit <= 0 || totals.credit <= 0) {
      throw new BadRequestException('Debit memo must contain debit and credit amounts.');
    }

    if (!amountsMatch(totals.debit, totals.credit)) {
      throw new BadRequestException('Debit memo debit and credit totals must balance.');
    }

    return {
      totalCredit: totals.credit,
      totalDebit: totals.debit,
    };
  }

  private validateLineCount(lines: Array<{ lineNumber: number }>) {
    if (lines.length < 2) {
      throw new BadRequestException('Add at least two entry rows.');
    }
  }

  private validateLineNumbers(lines: Array<{ lineNumber: number }>) {
    const lineNumbers = new Set<number>();

    for (const line of lines) {
      if (lineNumbers.has(line.lineNumber)) {
        throw new BadRequestException(`Duplicate line number: ${line.lineNumber}.`);
      }

      lineNumbers.add(line.lineNumber);
    }
  }

  private validateLineAmounts(line: { lineNumber: number; debit: number | string | Prisma.Decimal; credit: number | string | Prisma.Decimal }) {
    const debit = Number(line.debit || 0);
    const credit = Number(line.credit || 0);

    if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) {
      throw new BadRequestException(`Line ${line.lineNumber} amounts must be valid non-negative numbers.`);
    }

    if (debit > 0 && credit > 0) {
      throw new BadRequestException(`Line ${line.lineNumber} cannot have both debit and credit.`);
    }

    if (debit <= 0 && credit <= 0) {
      throw new BadRequestException(`Line ${line.lineNumber} must have either debit or credit.`);
    }
  }
}
