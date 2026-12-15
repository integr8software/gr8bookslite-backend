import { BadRequestException } from '@nestjs/common';
import { PaymentTypeClassification } from '#gr8neo/prisma/books';
import { resolveCashVoucherPaymentType, resolveDisbursementVoucherPaymentType } from './payment-voucher-payment-type.util';

const cash = { id: 3n, name: 'Cash', classification: PaymentTypeClassification.CASH };
const check = { id: 4n, name: 'Check', classification: PaymentTypeClassification.CHECK };

function clientWith(findFirst: jest.Mock, findMany: jest.Mock = jest.fn().mockResolvedValue([])) {
  return { paymentType: { findFirst, findMany } } as never;
}

describe('resolveCashVoucherPaymentType', () => {
  it('defaults to the company CASH payment type when none is sent', async () => {
    const findFirst = jest.fn().mockResolvedValue(cash);
    await expect(resolveCashVoucherPaymentType(clientWith(findFirst), 7, {})).resolves.toEqual({
      paymentTypeId: 3n,
      paymentMethod: 'Cash',
      classification: PaymentTypeClassification.CASH,
    });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: 7, classification: PaymentTypeClassification.CASH }) }),
    );
  });

  it('rejects a payment type that is not classified as cash', async () => {
    const findFirst = jest.fn().mockResolvedValue(check);
    await expect(resolveCashVoucherPaymentType(clientWith(findFirst), 7, { paymentTypeId: '4' })).rejects.toThrow(
      'Cash Voucher requires a Payment Type classified as Cash.',
    );
  });

  it('asks for a CASH payment type when the company has none', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    await expect(resolveCashVoucherPaymentType(clientWith(findFirst), 7, { paymentMethod: 'Cash' })).rejects.toThrow(
      'Set up a Payment Type classified as Cash first.',
    );
  });

  it('does not treat a payment type merely named "Cash" as cash', async () => {
    const findFirst = jest.fn().mockResolvedValue({ id: 9n, name: 'Cash', classification: PaymentTypeClassification.BANK_TRANSFER });
    await expect(resolveCashVoucherPaymentType(clientWith(findFirst), 7, { paymentTypeId: '9' })).rejects.toThrow(BadRequestException);
  });
});

describe('resolveDisbursementVoucherPaymentType', () => {
  it('links a payment method name only when exactly one payment type matches', async () => {
    const findMany = jest.fn().mockResolvedValue([check]);
    await expect(resolveDisbursementVoucherPaymentType(clientWith(jest.fn(), findMany), 7, { paymentMethod: 'check' })).resolves.toEqual({
      paymentTypeId: 4n,
      paymentMethod: 'Check',
      classification: PaymentTypeClassification.CHECK,
    });
  });

  it('keeps an unknown payment method as text without a link', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    await expect(resolveDisbursementVoucherPaymentType(clientWith(jest.fn(), findMany), 7, { paymentMethod: 'Wire' })).resolves.toEqual({
      paymentTypeId: null,
      paymentMethod: 'Wire',
      classification: null,
    });
  });
});
