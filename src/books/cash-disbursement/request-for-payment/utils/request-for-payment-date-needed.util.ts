import { BadRequestException } from '@nestjs/common';

const DateOnlyPattern = /^\d{4}-\d{2}-\d{2}$/;
const ManilaDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Date Needed is a date and time. A date-only value (older clients) means 00:00 Manila time on that day.
 */
export function parseRequestForPaymentDateNeeded(value: string): Date {
  const date = DateOnlyPattern.test(value) ? new Date(`${value}T00:00:00+08:00`) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new BadRequestException('Date Needed must be a valid date and time.');
  return date;
}

/** Calendar date (YYYY-MM-DD) of an instant in Manila time. */
export function toManilaDateValue(date: Date): string {
  return ManilaDateFormatter.format(date);
}

/** Date Needed may be any time on or after the RFP Date (a date-only value stored as UTC midnight). */
export function isDateNeededBeforeDocumentDate(dateNeeded: Date, documentDate: Date): boolean {
  return toManilaDateValue(dateNeeded) < documentDate.toISOString().slice(0, 10);
}

const ManilaTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Manila',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Printable Manila date and time, e.g. "2026-11-25 17:00". */
export function toManilaDateTimeValue(date: Date): string {
  return `${toManilaDateValue(date)} ${ManilaTimeFormatter.format(date)}`;
}
