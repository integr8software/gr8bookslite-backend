import { Prisma } from '#gr8neo/prisma/books';

export function calculateLiquidationNet(lines: Array<{ amount: Prisma.Decimal; entrySide: string }>) {
  return lines.reduce((sum, line) => (line.entrySide === 'CREDIT' ? sum.minus(line.amount) : sum.plus(line.amount)), new Prisma.Decimal(0));
}

export function calculateCashAdvanceSettlement(input: {
  released: Prisma.Decimal;
  liquidated: Prisma.Decimal;
  refunded: Prisma.Decimal;
  reimbursed: Prisma.Decimal;
  finalPosted: boolean;
}) {
  const zero = new Prisma.Decimal(0);
  const advanceOutstanding = input.released.minus(Prisma.Decimal.min(input.liquidated, input.released)).minus(input.refunded);
  const reimbursementOutstanding = Prisma.Decimal.max(input.liquidated.minus(input.released), zero).minus(input.reimbursed);
  const status = !input.finalPosted
    ? 'Not Ready'
    : advanceOutstanding.gt(0)
      ? input.refunded.gt(0)
        ? 'Partially Refunded'
        : 'For Refund'
      : reimbursementOutstanding.gt(0)
        ? input.reimbursed.gt(0)
          ? 'Partially Reimbursed'
          : 'For Reimbursement'
        : advanceOutstanding.eq(0) && reimbursementOutstanding.eq(0)
          ? 'Settled'
          : 'Not Ready';
  return { advanceOutstanding, reimbursementOutstanding, status };
}

export function calculateLiquidationPosting(input: {
  amount: Prisma.Decimal;
  released: Prisma.Decimal;
  alreadyLiquidated: Prisma.Decimal;
  refunded: Prisma.Decimal;
}) {
  const zero = new Prisma.Decimal(0);
  const availableAdvance = Prisma.Decimal.max(zero, input.released.minus(input.refunded).minus(Prisma.Decimal.min(input.alreadyLiquidated, input.released)));
  const advanceCleared = Prisma.Decimal.min(input.amount, availableAdvance);
  return { advanceCleared, employeePayable: input.amount.minus(advanceCleared) };
}
