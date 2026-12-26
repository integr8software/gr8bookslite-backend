import { getNextRequestForPaymentSchedule, getRequestForPaymentScheduleError } from './request-for-payment-schedule.util';

const row = (id: string, dueDate: string, amount = 10000, installmentNo = 1) => ({ id, dueDate, amount, installmentNo, percentage: 0, remarks: '' });
const rows = [row('c', '2027-03-30'), row('a', '2027-01-30'), row('b', '2027-02-28')];
const used = (reserved: number, schedules: Record<string, number> = {}) => [{ reserved, paid: 0, schedules: new Map(Object.entries(schedules)) }];

describe('getRequestForPaymentScheduleError', () => {
  const request = { documentDate: '2026-12-26', netPayable: 30000, currencyCode: 'PHP' };

  it('accepts no schedule, a balanced one, and a check due on the RFP Date', () => {
    expect(getRequestForPaymentScheduleError([], request)).toBeNull();
    expect(getRequestForPaymentScheduleError(rows, request)).toBeNull();
    expect(getRequestForPaymentScheduleError([row('a', '2026-12-26', 30000)], request)).toBeNull();
    expect(getRequestForPaymentScheduleError([row('a', '2027-01-30', 0.1), row('b', '2027-01-30', 0.2)], { ...request, netPayable: 0.3 })).toBeNull();
  });

  it('rejects an unbalanced total, an early or missing date, a zero amount and repeated rows', () => {
    expect(getRequestForPaymentScheduleError(rows.slice(1), request)).toContain('must equal the net payable amount');
    expect(getRequestForPaymentScheduleError([row('a', '2026-12-25', 30000)], request)).toContain('earlier than the RFP Date');
    expect(getRequestForPaymentScheduleError([row('a', '', 30000)], request)).toContain('valid due date');
    expect(getRequestForPaymentScheduleError([row('a', '2027-01-30', 0)], request)).toContain('greater than zero');
    expect(getRequestForPaymentScheduleError([row('a', '2027-01-30', 15000), row('a', '2027-02-28', 15000)], request)).toContain('unique');
  });
});

describe('getNextRequestForPaymentSchedule', () => {
  it('starts with the earliest due date and has none without rows or when all are used', () => {
    expect(getNextRequestForPaymentSchedule(rows, [])).toEqual({ id: 'a', dueDate: '2027-01-30', amount: 10000 });
    expect(getNextRequestForPaymentSchedule([], used(5))).toBeNull();
    expect(getNextRequestForPaymentSchedule(rows, used(30000, { a: 10000, b: 10000, c: 10000 }))).toBeNull();
  });

  it('offers a cancelled first check again while the second is used', () => {
    expect(getNextRequestForPaymentSchedule(rows, used(10000, { b: 10000 }))).toMatchObject({ id: 'a', amount: 10000 });
  });

  it('offers what is left of an underpaid row', () => {
    expect(getNextRequestForPaymentSchedule(rows, used(6000, { a: 6000 }))).toMatchObject({ id: 'a', amount: 4000 });
  });

  it('takes overpayments and amounts without a row from the earliest rows', () => {
    expect(getNextRequestForPaymentSchedule(rows, used(15000, { a: 15000 }))).toMatchObject({ id: 'b', amount: 5000 });
    expect(getNextRequestForPaymentSchedule(rows, used(12000))).toMatchObject({ id: 'b', amount: 8000 });
  });

  it('adds up one row paid through several request lines', () => {
    expect(getNextRequestForPaymentSchedule(rows, [...used(4000, { a: 4000 }), ...used(6000, { a: 6000 })])).toMatchObject({ id: 'b' });
  });
});
