import type { Prisma } from '#gr8neo/prisma/books';
import { roundMoney } from '../../../../common/utils/money.util';
import type { RequestForPaymentNextScheduleDto } from '../dto/request-for-payment-next-schedule-response.dto';
import type { RequestForPaymentScheduleDto } from '../dto/request-for-payment-schedule.dto';
import type { RequestForPaymentLineConsumption } from './request-for-payment-balance.util';

export function readRequestForPaymentSchedules(value: Prisma.JsonValue | null | undefined): RequestForPaymentScheduleDto[] {
  return Array.isArray(value) ? (value as unknown as RequestForPaymentScheduleDto[]) : [];
}

export function getRequestForPaymentScheduleError(
  rows: RequestForPaymentScheduleDto[],
  request: { documentDate: string; netPayable: number; currencyCode: string },
): string | null {
  if (rows.length === 0) return null;
  if (new Set(rows.map((row) => row.id)).size !== rows.length) return 'Payment Schedule rows must be unique.';
  for (const [index, row] of rows.entries()) {
    if (!(row.amount > 0)) return `Payment Schedule row ${index + 1} needs an amount greater than zero.`;
    if (!row.dueDate || Number.isNaN(Date.parse(row.dueDate))) return `Payment Schedule row ${index + 1} needs a valid due date.`;
    if (row.dueDate < request.documentDate) return `Payment Schedule row ${index + 1} cannot be due earlier than the RFP Date.`;
  }
  const total = roundMoney(rows.reduce((sum, row) => sum + row.amount, 0));
  const netPayable = roundMoney(request.netPayable);
  return total === netPayable
    ? null
    : `Payment Schedule total (${request.currencyCode} ${total.toFixed(2)}) must equal the net payable amount (${request.currencyCode} ${netPayable.toFixed(2)}).`;
}

export function getNextRequestForPaymentSchedule(
  rows: RequestForPaymentScheduleDto[],
  consumption: Iterable<RequestForPaymentLineConsumption>,
): RequestForPaymentNextScheduleDto | null {
  const linked = new Map<string, number>();
  let reserved = 0;
  for (const line of consumption) {
    reserved += line.reserved;
    for (const [id, amount] of line.schedules ?? []) linked.set(id, roundMoney((linked.get(id) ?? 0) + amount));
  }
  const remaining = [...rows]
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate) || left.installmentNo - right.installmentNo)
    .map((row) => ({ id: row.id, dueDate: row.dueDate, amount: row.amount, taken: Math.min(row.amount, linked.get(row.id) ?? 0) }));
  let unallocated = roundMoney(reserved - remaining.reduce((sum, row) => sum + row.taken, 0));
  for (const row of remaining) {
    const extra = Math.min(unallocated, roundMoney(row.amount - row.taken));
    unallocated = roundMoney(unallocated - extra);
    const amount = roundMoney(row.amount - row.taken - extra);
    if (amount > 0) return { id: row.id, dueDate: row.dueDate, amount };
  }
  return null;
}
