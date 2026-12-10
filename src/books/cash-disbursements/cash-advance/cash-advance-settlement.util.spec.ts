import { Prisma } from '#gr8neo/prisma/books';
import { calculateCashAdvanceSettlement } from './cash-advance-settlement.util';

const D = (value: string) => new Prisma.Decimal(value);
const calculate = (released: string, liquidated: string, refunded = '0', reimbursed = '0', finalPosted = true) =>
  calculateCashAdvanceSettlement({
    released: D(released),
    liquidated: D(liquidated),
    employeePayable: Prisma.Decimal.max(D(liquidated).minus(D(released)), D('0')),
    refunded: D(refunded),
    reimbursed: D(reimbursed),
    finalPosted,
  });

describe('Cash Advance settlement balances', () => {
  it('deducts posted reimbursements from net employee spending above the release', () => {
    expect(calculate('2000', '2500').reimbursementOutstanding.toFixed(2)).toBe('500.00');
    expect(calculate('2000', '2500', '0', '468.75').reimbursementOutstanding.toFixed(2)).toBe('31.25');
    expect(calculate('2000', '2500', '0', '500').status).toBe('Settled');
    expect(calculate('2000', '2500', '0', '500.01').status).toBe('Not Ready');
  });
  it('settles inclusive withholding using the actual employee payment', () => {
    expect(calculate('5000', '5450.90').reimbursementOutstanding.toFixed(2)).toBe('450.90');
    expect(calculate('5000', '5450.90', '0', '450.90').status).toBe('Settled');
    expect(calculate('5000', '4950.90').advanceOutstanding.toFixed(2)).toBe('49.10');
    expect(calculate('5000', '4950.90', '49.10').status).toBe('Settled');
  });
  it('settles exact ₱10,000 liquidation without another cash document', () => {
    const result = calculate('10000', '10000');
    expect(result.status).toBe('Settled');
    expect(result.advanceOutstanding.toFixed(2)).toBe('0.00');
    expect(result.reimbursementOutstanding.toFixed(2)).toBe('0.00');
  });

  it('keeps ₱2,000 employee payable until reimbursement is posted', () => {
    expect(calculate('10000', '12000').status).toBe('For Reimbursement');
    expect(calculate('10000', '12000', '0', '1000').status).toBe('Partially Reimbursed');
    expect(calculate('10000', '12000', '0', '2000').status).toBe('Settled');
  });

  it('keeps ₱2,000 employee advance until AR refund is posted', () => {
    expect(calculate('10000', '8000').status).toBe('For Refund');
    expect(calculate('10000', '8000', '1000').status).toBe('Partially Refunded');
    expect(calculate('10000', '8000', '2000').status).toBe('Settled');
  });

  it('does not request a refund for interim partial liquidation', () => {
    const result = calculate('5000', '3000', '0', '0', false);
    expect(result.status).toBe('Not Ready');
    expect(result.advanceOutstanding.toFixed(2)).toBe('2000.00');
  });

  it('keeps a reimbursed employee payable separate from a later unused release', () => {
    const result = calculateCashAdvanceSettlement({
      released: D('2000'),
      liquidated: D('1700'),
      employeePayable: D('200'),
      refunded: D('0'),
      reimbursed: D('200'),
      finalPosted: true,
    });
    expect(result.advanceOutstanding.toFixed(2)).toBe('500.00');
    expect(result.reimbursementOutstanding.toFixed(2)).toBe('0.00');
    expect(result.status).toBe('For Refund');
  });

  it('does not settle over-refund or over-reimbursement after a reversal', () => {
    expect(calculate('10000', '8000', '3000').status).toBe('Not Ready');
    expect(calculate('10000', '12000', '1000').status).toBe('Not Ready');
    expect(calculate('10000', '8000', '0', '1000').status).toBe('Not Ready');
    expect(calculate('10000', '10000', '0', '2000').status).toBe('Not Ready');
  });

  it('uses decimal cents without floating-point drift', () => {
    expect(calculate('0.30', '0.10', '0.20').status).toBe('Settled');
  });
});
