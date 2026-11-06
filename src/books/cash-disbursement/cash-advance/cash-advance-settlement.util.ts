import { Prisma } from '#gr8neo/prisma/books';

export function calculateCashAdvanceSettlement(input: {
  released: Prisma.Decimal;
  liquidated: Prisma.Decimal;
  refunded: Prisma.Decimal;
  reimbursed: Prisma.Decimal;
  finalPosted: boolean;
  employeePayable?: Prisma.Decimal;
}) {
  const zero = new Prisma.Decimal(0);
  const advanceOutstanding = input.released.minus(Prisma.Decimal.min(input.liquidated, input.released)).minus(input.refunded);
  const reimbursementOutstanding = Prisma.Decimal.max(input.employeePayable ?? input.liquidated.minus(input.released), zero).minus(input.reimbursed);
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
