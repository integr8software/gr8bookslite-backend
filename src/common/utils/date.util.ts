import { BadRequestException } from '@nestjs/common';
import { TermDateMode, TermType } from '#gr8neo/prisma/books';

const IsoDatePrefixPattern = /^(\d{4}-\d{2}-\d{2})(?:$|T)/;

export function parseUtcDateOnly(value: string, fieldName = 'date') {
  const match = value.match(IsoDatePrefixPattern);
  if (!match) {
    throw invalidDate(fieldName);
  }

  const dateOnly = match[1];
  const date = new Date(`${dateOnly}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dateOnly) {
    throw invalidDate(fieldName);
  }

  return date;
}

export function toDateValue(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** Business time zone offset (Asia/Manila has no daylight saving). */
const ManilaOffset = '+08:00';
const DateOnlyPattern = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parses a date-time entered for a business event. A date-only value means 00:00 Manila time; a date-time
 * without an offset is read as Manila time.
 */
export function parseManilaDateTime(value: string, fieldName = 'date') {
  const text = value.trim();
  const iso = DateOnlyPattern.test(text) ? `${text}T00:00:00${ManilaOffset}` : /[zZ]|[+-]\d{2}:?\d{2}$/.test(text) ? text : `${text}${ManilaOffset}`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw invalidDate(fieldName);
  return date;
}

/** The last millisecond (23:59:59.999 Manila time) of the Manila calendar day that contains the given moment. */
export function endOfManilaDay(date: Date) {
  const manilaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  return new Date(`${manilaDay}T23:59:59.999${ManilaOffset}`);
}

/** "Nov 27, 2026 2:00 PM" in Manila time, for audit descriptions. */
export function formatManilaDateTime(date: Date) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export interface CalculateTermDueDateOptions {
  term: {
    termType: TermType;
    dateMode?: TermDateMode;
    period?: number;
  };
  documentDate: string | Date;
  deliveryDate?: string | Date | null;
}

export function calculateTermDueDate(options: CalculateTermDueDateOptions): Date | null {
  const { term, documentDate } = options;

  const base = typeof documentDate === 'string' ? parseUtcDateOnly(documentDate) : new Date(documentDate);
  const period = term.period ?? 0;
  const result = new Date(base);

  if (term.dateMode === TermDateMode.MONTH) {
    result.setUTCMonth(result.getUTCMonth() + period);
  } else if (term.dateMode === TermDateMode.YEAR) {
    result.setUTCFullYear(result.getUTCFullYear() + period);
  } else {
    result.setUTCDate(result.getUTCDate() + period);
  }

  return result;
}

function invalidDate(fieldName: string) {
  return new BadRequestException(`${fieldName} must be a valid ISO date.`);
}
