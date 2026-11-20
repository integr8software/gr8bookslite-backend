import { Prisma } from '#gr8neo/prisma/books';

/**
 * Pure Cash Advance limit evaluation. Two independent running limits apply to the
 * accountable employee (Advance Recipient):
 * - Employee limit: utilization across every Cash Advance Type.
 * - Type limit: utilization within the selected Cash Advance Type only.
 * A null limit means "no limit" and is never treated as zero; zero is a real limit.
 * All amounts are company base currency.
 */

type Decimal = Prisma.Decimal;

export type CashAdvanceLimitKind = 'EMPLOYEE' | 'TYPE';
export type CashAdvanceLimitResult = 'WITHIN_LIMITS' | 'EXCEEDS_EMPLOYEE' | 'EXCEEDS_TYPE' | 'EXCEEDS_BOTH' | 'NO_LIMIT';

export type CashAdvanceLimitCheck = {
  kind: CashAdvanceLimitKind;
  /** Configured limit; null when none applies. */
  limit: string | null;
  utilized: string;
  /** Signed limit − utilized; negative when already over the limit. */
  remaining: string | null;
  /** max(0, remaining) — what the UI shows as available. */
  available: string | null;
  /** max(0, −remaining): over-limit exposure that already exists before this request. */
  existingOverLimit: string;
  /** Signed limit − utilized − requested. */
  remainingAfter: string | null;
  /** Total exposure above the limit after this request: max(0, utilized + requested − limit). */
  exposureOverLimit: string;
  /** Portion of this request above the limit: min(requested, exposureOverLimit). */
  excess: string;
  exceeded: boolean;
};

export type CashAdvanceLimitEvaluation = {
  requested: string;
  employee: CashAdvanceLimitCheck;
  type: CashAdvanceLimitCheck & { cashAdvanceTypeId: string | null; cashAdvanceTypeName: string | null };
  result: CashAdvanceLimitResult;
};

const zero = () => new Prisma.Decimal(0);

export function roundMoneyDecimal(value: Decimal) {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** Converts a transaction-currency amount to base currency using the document exchange rate. */
export function toBaseCurrencyAmount(amount: Prisma.Decimal.Value, exchangeRate: Prisma.Decimal.Value | null | undefined): Decimal {
  const rate = new Prisma.Decimal(exchangeRate ?? 1);
  return roundMoneyDecimal(new Prisma.Decimal(amount).times(rate.isZero() || rate.isNegative() ? 1 : rate));
}

export function evaluateCashAdvanceLimit(kind: CashAdvanceLimitKind, limit: Decimal | null, utilized: Decimal, requested: Decimal): CashAdvanceLimitCheck {
  if (limit === null) {
    return {
      kind,
      limit: null,
      utilized: utilized.toFixed(2),
      remaining: null,
      available: null,
      existingOverLimit: '0.00',
      remainingAfter: null,
      exposureOverLimit: '0.00',
      excess: '0.00',
      exceeded: false,
    };
  }
  const remaining = limit.minus(utilized);
  const remainingAfter = remaining.minus(requested);
  const exposureOverLimit = Prisma.Decimal.max(zero(), remainingAfter.negated());
  const excess = Prisma.Decimal.min(requested, exposureOverLimit);
  return {
    kind,
    limit: limit.toFixed(2),
    utilized: utilized.toFixed(2),
    remaining: remaining.toFixed(2),
    available: Prisma.Decimal.max(zero(), remaining).toFixed(2),
    existingOverLimit: Prisma.Decimal.max(zero(), remaining.negated()).toFixed(2),
    remainingAfter: remainingAfter.toFixed(2),
    exposureOverLimit: exposureOverLimit.toFixed(2),
    excess: excess.toFixed(2),
    exceeded: excess.gt(0),
  };
}

export function evaluateCashAdvanceLimits(input: {
  requested: Decimal;
  employeeLimit: Decimal | null;
  employeeUtilized: Decimal;
  typeLimit: Decimal | null;
  typeUtilized: Decimal;
  cashAdvanceTypeId?: string | null;
  cashAdvanceTypeName?: string | null;
}): CashAdvanceLimitEvaluation {
  const employee = evaluateCashAdvanceLimit('EMPLOYEE', input.employeeLimit, input.employeeUtilized, input.requested);
  const type = evaluateCashAdvanceLimit('TYPE', input.typeLimit, input.typeUtilized, input.requested);
  const result: CashAdvanceLimitResult =
    employee.exceeded && type.exceeded
      ? 'EXCEEDS_BOTH'
      : employee.exceeded
        ? 'EXCEEDS_EMPLOYEE'
        : type.exceeded
          ? 'EXCEEDS_TYPE'
          : employee.limit === null && type.limit === null
            ? 'NO_LIMIT'
            : 'WITHIN_LIMITS';
  return {
    requested: input.requested.toFixed(2),
    employee,
    type: { ...type, cashAdvanceTypeId: input.cashAdvanceTypeId ?? null, cashAdvanceTypeName: input.cashAdvanceTypeName ?? null },
    result,
  };
}

export type CashAdvanceRestrictingLimit = 'EMPLOYEE' | 'TYPE' | 'BOTH';

/**
 * Maximum additional amount requestable without exceeding any configured limit: the lower
 * available balance of the configured limits; null when neither limit is configured.
 */
export function summarizeCashAdvanceLimitCapacity(
  employee: Pick<CashAdvanceLimitCheck, 'available'>,
  type: Pick<CashAdvanceLimitCheck, 'available'>,
): { maximumAvailable: string | null; restrictingLimit: CashAdvanceRestrictingLimit | null } {
  const employeeAvailable = employee.available === null ? null : new Prisma.Decimal(employee.available);
  const typeAvailable = type.available === null ? null : new Prisma.Decimal(type.available);
  if (employeeAvailable === null && typeAvailable === null) return { maximumAvailable: null, restrictingLimit: null };
  if (typeAvailable === null) return { maximumAvailable: employeeAvailable!.toFixed(2), restrictingLimit: 'EMPLOYEE' };
  if (employeeAvailable === null) return { maximumAvailable: typeAvailable.toFixed(2), restrictingLimit: 'TYPE' };
  const restrictingLimit = employeeAvailable.eq(typeAvailable) ? 'BOTH' : employeeAvailable.lt(typeAvailable) ? 'EMPLOYEE' : 'TYPE';
  return { maximumAvailable: Prisma.Decimal.min(employeeAvailable, typeAvailable).toFixed(2), restrictingLimit };
}

export function isCashAdvanceOverLimit(evaluation: Pick<CashAdvanceLimitEvaluation, 'result'>) {
  return evaluation.result === 'EXCEEDS_EMPLOYEE' || evaluation.result === 'EXCEEDS_TYPE' || evaluation.result === 'EXCEEDS_BOTH';
}

export function formatCashAdvanceLimitAmount(value: string | Decimal, currencyCode = 'PHP') {
  const amount = Number(typeof value === 'string' ? value : value.toFixed(2));
  try {
    return new Intl.NumberFormat('en-PH', { style: 'currency', currency: currencyCode, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  } catch {
    return `${currencyCode} ${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

function violationPhrases(evaluation: CashAdvanceLimitEvaluation, currencyCode: string) {
  return [
    evaluation.employee.exceeded ? `the Employee Limit by ${formatCashAdvanceLimitAmount(evaluation.employee.excess, currencyCode)}` : null,
    evaluation.type.exceeded ? `the Cash Advance Type Limit by ${formatCashAdvanceLimitAmount(evaluation.type.excess, currencyCode)}` : null,
  ].filter((phrase): phrase is string => phrase !== null);
}

/** Blocking message; each exceeded limit keeps its own excess — never summed. */
export function describeCashAdvanceLimitBlock(evaluation: CashAdvanceLimitEvaluation, currencyCode = 'PHP') {
  return `Submission blocked. The requested amount exceeds ${violationPhrases(evaluation, currencyCode).join(' and ')}.`;
}

/** Warning for a permitted over-limit submission. */
export function describeCashAdvanceLimitWarning(evaluation: CashAdvanceLimitEvaluation, currencyCode = 'PHP') {
  return `Warning: This request exceeds ${violationPhrases(evaluation, currencyCode).join(' and ')}. Submission is permitted under company policy and will be flagged for approval.`;
}
