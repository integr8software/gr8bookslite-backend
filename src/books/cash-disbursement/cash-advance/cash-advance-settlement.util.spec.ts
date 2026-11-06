import { Prisma } from '#gr8neo/prisma/books';
import { calculateCashAdvanceSettlement } from './cash-advance-settlement.util';

const D = (value: string) => new Prisma.Decimal(value);
const calculate = (released: string, liquidated: string, refunded = '0', reimbursed = '0', finalPosted = true) =>
  calculateCashAdvanceSettlement({
    released: D(released),
    liquidated: D(liquidated),
    refunded: D(refunded),
    reimbursed: D(reimbursed),
    finalPosted,
  });

describe('Cash Advance settlement balances', () => {
  it('reimburses only the posted employee payable after withholding, preserving gross liquidation', () => {
    const input = { released: D('2500'), liquidated: D('10000'), employeePayable: D('7410.71'), refunded: D('0'), reimbursed: D('0'), finalPosted: true };
    expect(calculateCashAdvanceSettlement(input).reimbursementOutstanding.toFixed(2)).toBe('7410.71');
    expect(calculateCashAdvanceSettlement({ ...input, reimbursed: D('1000') }).reimbursementOutstanding.toFixed(2)).toBe('6410.71');
    expect(calculateCashAdvanceSettlement({ ...input, reimbursed: D('7410.71') }).status).toBe('Settled');
    expect(calculateCashAdvanceSettlement({ ...input, reimbursed: D('7500') }).status).toBe('Not Ready');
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

  it('does not settle over-refund or over-reimbursement after a reversal', () => {
    expect(calculate('10000', '8000', '3000').status).toBe('Not Ready');
    expect(calculate('10000', '10000', '0', '2000').status).toBe('Not Ready');
  });

  it('uses decimal cents without floating-point drift', () => {
    expect(calculate('0.30', '0.10', '0.20').status).toBe('Settled');
  });
});
