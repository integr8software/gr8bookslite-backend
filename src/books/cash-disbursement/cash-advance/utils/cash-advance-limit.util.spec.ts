import { Prisma } from '#gr8neo/prisma/books';
import {
  describeCashAdvanceLimitBlock,
  describeCashAdvanceLimitWarning,
  evaluateCashAdvanceLimit,
  evaluateCashAdvanceLimits,
  isCashAdvanceOverLimit,
  summarizeCashAdvanceLimitCapacity,
  toBaseCurrencyAmount,
} from './cash-advance-limit.util';

const d = (value: number | string) => new Prisma.Decimal(value);
const evaluate = (requested: number, employee: [number | null, number], type: [number | null, number], typeName: string | null = 'Travel') =>
  evaluateCashAdvanceLimits({
    requested: d(requested),
    employeeLimit: employee[0] === null ? null : d(employee[0]),
    employeeUtilized: d(employee[1]),
    typeLimit: type[0] === null ? null : d(type[0]),
    typeUtilized: d(type[1]),
    cashAdvanceTypeId: '4',
    cashAdvanceTypeName: typeName,
  });

describe('evaluateCashAdvanceLimits', () => {
  it.each([
    ['both limits available', 500, [10000, 6000], [5000, 1000], 'WITHIN_LIMITS'],
    ['employee limit exceeded', 5000, [10000, 6000], [10000, 0], 'EXCEEDS_EMPLOYEE'],
    ['type limit exceeded', 2000, [10000, 0], [5000, 4000], 'EXCEEDS_TYPE'],
    ['both exceeded', 5000, [10000, 6000], [5000, 4000], 'EXCEEDS_BOTH'],
    ['exactly equal to both available balances', 1000, [5000, 4000], [3000, 2000], 'WITHIN_LIMITS'],
    ['no configured limit', 99999, [null, 500], [null, 500], 'NO_LIMIT'],
    ['only the type limit configured', 100, [null, 0], [500, 0], 'WITHIN_LIMITS'],
    ['zero available balance', 0.01, [1000, 1000], [null, 0], 'EXCEEDS_EMPLOYEE'],
    ['a configured zero limit', 1, [0, 0], [null, 0], 'EXCEEDS_EMPLOYEE'],
  ] as const)('%s', (_label, requested, employee, type, result) => {
    expect(evaluate(requested, [...employee], [...type]).result).toBe(result);
  });

  it('reports each limit with its own excess (business example: request 5,000)', () => {
    const evaluation = evaluate(5000, [10000, 6000], [5000, 4000]);
    expect(evaluation.employee).toMatchObject({ limit: '10000.00', utilized: '6000.00', available: '4000.00', remainingAfter: '-1000.00', excess: '1000.00' });
    expect(evaluation.type).toMatchObject({ limit: '5000.00', utilized: '4000.00', available: '1000.00', remainingAfter: '-4000.00', excess: '4000.00' });
    expect(evaluation.requested).toBe('5000.00');
  });

  it('keeps the signed remaining balance when already over the limit, and caps the request excess at the request', () => {
    const check = evaluateCashAdvanceLimit('EMPLOYEE', d(10000), d(12000), d(1000));
    expect(check).toMatchObject({ remaining: '-2000.00', available: '0.00', remainingAfter: '-3000.00', exposureOverLimit: '3000.00', excess: '1000.00' });
  });

  it('never treats a missing limit as zero', () => {
    const check = evaluateCashAdvanceLimit('TYPE', null, d(800), d(200));
    expect(check).toMatchObject({ limit: null, available: null, remaining: null, exceeded: false, excess: '0.00' });
  });

  it('flags only exceeded results as over limit', () => {
    expect(isCashAdvanceOverLimit({ result: 'EXCEEDS_BOTH' })).toBe(true);
    expect(isCashAdvanceOverLimit({ result: 'NO_LIMIT' })).toBe(false);
    expect(isCashAdvanceOverLimit({ result: 'WITHIN_LIMITS' })).toBe(false);
  });
});

describe('toBaseCurrencyAmount', () => {
  it('converts with the document exchange rate and rounds to centavos', () => {
    expect(toBaseCurrencyAmount('100.005', 1).toFixed(2)).toBe('100.01');
    expect(toBaseCurrencyAmount('100', '56.123456').toFixed(2)).toBe('5612.35');
  });

  it('treats a missing or invalid rate as 1', () => {
    expect(toBaseCurrencyAmount('250', null).toFixed(2)).toBe('250.00');
    expect(toBaseCurrencyAmount('250', 0).toFixed(2)).toBe('250.00');
  });
});

describe('summarizeCashAdvanceLimitCapacity', () => {
  const capacity = (employee: string | null, type: string | null) => summarizeCashAdvanceLimitCapacity({ available: employee }, { available: type });

  it.each([
    ['A: both configured, type lower', '12000.00', '4000.00', '4000.00', 'TYPE'],
    ['B: employee limit only', '12000.00', null, '12000.00', 'EMPLOYEE'],
    ['C: type limit only', null, '30000.00', '30000.00', 'TYPE'],
    ['D: neither configured', null, null, null, null],
    ['E: employee lower', '8000.00', '80000.00', '8000.00', 'EMPLOYEE'],
    ['F: type lower', '20000.00', '4000.00', '4000.00', 'TYPE'],
    ['equal available balances', '5000.00', '5000.00', '5000.00', 'BOTH'],
    ['zero available', '0.00', '900.00', '0.00', 'EMPLOYEE'],
  ] as const)('%s', (_label, employee, type, maximumAvailable, restrictingLimit) => {
    expect(capacity(employee, type)).toEqual({ maximumAvailable, restrictingLimit });
  });

  it('accounts for utilization, not configured limits alone (scenario A)', () => {
    const evaluation = evaluate(0, [25000, 13000], [10000, 6000]);
    expect(summarizeCashAdvanceLimitCapacity(evaluation.employee, evaluation.type)).toEqual({ maximumAvailable: '4000.00', restrictingLimit: 'TYPE' });
  });
});

describe('existing over-limit exposure', () => {
  it('keeps the signed remaining and separates existing, additional and projected exposure', () => {
    const check = evaluateCashAdvanceLimit('TYPE', d(5000), d(5500), d(1000));
    expect(check).toMatchObject({ remaining: '-500.00', available: '0.00', existingOverLimit: '500.00', excess: '1000.00', exposureOverLimit: '1500.00' });
  });

  it('reports no existing exposure within the limit or without one', () => {
    expect(evaluateCashAdvanceLimit('EMPLOYEE', d(1000), d(400), d(0)).existingOverLimit).toBe('0.00');
    expect(evaluateCashAdvanceLimit('EMPLOYEE', null, d(400), d(0)).existingOverLimit).toBe('0.00');
  });
});

describe('limit messages', () => {
  it('blocks with the employee excess', () => {
    const evaluation = evaluate(8000, [100000, 95000], [null, 0]);
    expect(describeCashAdvanceLimitBlock(evaluation)).toBe('Submission blocked. The requested amount exceeds the Employee Limit by ₱3,000.00.');
  });

  it('warns with the employee excess when policy allows submission', () => {
    const evaluation = evaluate(8000, [100000, 95000], [null, 0]);
    expect(describeCashAdvanceLimitWarning(evaluation)).toBe(
      'Warning: This request exceeds the Employee Limit by ₱3,000.00. Submission is permitted under company policy and will be flagged for approval.',
    );
  });

  it('lists both limits separately without summing the excess (brief example)', () => {
    expect(describeCashAdvanceLimitBlock(evaluate(5000, [10000, 6000], [5000, 4000]))).toBe(
      'Submission blocked. The requested amount exceeds the Employee Limit by ₱1,000.00 and the Cash Advance Type Limit by ₱4,000.00.',
    );
  });
});
