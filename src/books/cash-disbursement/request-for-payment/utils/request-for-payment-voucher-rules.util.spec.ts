import { PaymentTypeClassification } from '#gr8neo/prisma/books';
import { getAllowedVoucherTypes, isCashPaymentType } from './request-for-payment-voucher-rules.util';

describe('request-for-payment voucher rules', () => {
  it('treats only the CASH classification as cash', () => {
    expect(isCashPaymentType(PaymentTypeClassification.CASH)).toBe(true);
    expect(isCashPaymentType(PaymentTypeClassification.BANK_TRANSFER)).toBe(false);
    expect(isCashPaymentType(PaymentTypeClassification.CHECK)).toBe(false);
    expect(isCashPaymentType(null)).toBe(false);
    expect(isCashPaymentType(undefined)).toBe(false);
  });

  it('allows CV and DV when partial payments are on, whatever the payment method', () => {
    expect(getAllowedVoucherTypes({ allowPartialPayments: true, paymentTypeClassification: PaymentTypeClassification.CASH })).toEqual(['CV', 'DV']);
    expect(getAllowedVoucherTypes({ allowPartialPayments: true, paymentTypeClassification: PaymentTypeClassification.CHECK })).toEqual(['CV', 'DV']);
  });

  it('allows CV and DV when no payment method is set', () => {
    expect(getAllowedVoucherTypes({ allowPartialPayments: false, paymentTypeClassification: null })).toEqual(['CV', 'DV']);
  });

  it('allows only CV for a cash payment method', () => {
    expect(getAllowedVoucherTypes({ allowPartialPayments: false, paymentTypeClassification: PaymentTypeClassification.CASH })).toEqual(['CV']);
  });

  it('allows only DV for any other payment method', () => {
    for (const classification of [
      PaymentTypeClassification.BANK_TRANSFER,
      PaymentTypeClassification.CHECK,
      PaymentTypeClassification.DIGITAL_WALLET,
      PaymentTypeClassification.DEBIT_MEMO,
    ]) {
      expect(getAllowedVoucherTypes({ allowPartialPayments: false, paymentTypeClassification: classification })).toEqual(['DV']);
    }
  });
});
