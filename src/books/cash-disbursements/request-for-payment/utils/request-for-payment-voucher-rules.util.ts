import { PaymentTypeClassification } from '#gr8neo/prisma/books';

/** Vouchers that can pay a Request for Payment through Copy From. */
export type RequestForPaymentVoucherType = 'CV' | 'DV';

export const RequestForPaymentVoucherTypes: readonly RequestForPaymentVoucherType[] = ['CV', 'DV'];

/**
 * Cash is decided only by the Payment Type classification. A Payment Type named "Cash" but
 * classified otherwise is not cash, and there is no built-in "Cash" option any more.
 */
export function isCashPaymentType(classification: PaymentTypeClassification | null | undefined): boolean {
  return classification === PaymentTypeClassification.CASH;
}

/**
 * Which vouchers may pay the request:
 * - Allow Partial Payments on, or no Payment Method: Cash Voucher and/or Disbursement Voucher.
 * - Payment Method classified CASH: Cash Voucher only.
 * - Any other Payment Method: Disbursement Voucher only.
 */
export function getAllowedVoucherTypes(input: {
  allowPartialPayments: boolean;
  paymentTypeClassification: PaymentTypeClassification | null | undefined;
}): RequestForPaymentVoucherType[] {
  if (input.allowPartialPayments || !input.paymentTypeClassification) return ['CV', 'DV'];
  return isCashPaymentType(input.paymentTypeClassification) ? ['CV'] : ['DV'];
}
