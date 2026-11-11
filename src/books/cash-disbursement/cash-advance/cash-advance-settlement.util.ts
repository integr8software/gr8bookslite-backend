import { Prisma } from '#gr8neo/prisma/books';

export function calculateCashAdvanceSettlement(input: {
  released: Prisma.Decimal;
  liquidated: Prisma.Decimal;
  refunded: Prisma.Decimal;
  reimbursed: Prisma.Decimal;
  employeePayable: Prisma.Decimal;
  finalPosted: boolean;
}) {
  const advanceOutstanding = input.released.minus(input.liquidated.minus(input.employeePayable)).minus(input.refunded);
  const reimbursementOutstanding = input.employeePayable.minus(input.reimbursed);
  const status =
    !input.finalPosted || advanceOutstanding.lt(0) || reimbursementOutstanding.lt(0)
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
