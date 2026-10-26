import { Prisma } from '#gr8neo/prisma/books';
import { calculateCashAdvanceSettlement, calculateLiquidationNet, calculateLiquidationPosting } from './cash-advance-settlement.util';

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

  it.each([
    ['10000', '10000', '10000', '0'],
    ['12000', '10000', '10000', '2000'],
    ['8000', '10000', '8000', '0'],
  ])('posts liquidation %s against release %s once', (amount, released, expectedAdvance, expectedPayable) => {
    const result = calculateLiquidationPosting({ amount: D(amount), released: D(released), alreadyLiquidated: D('0'), refunded: D('0') });
    expect(result.advanceCleared.toFixed(2)).toBe(D(expectedAdvance).toFixed(2));
    expect(result.employeePayable.toFixed(2)).toBe(D(expectedPayable).toFixed(2));
  });

  it('clears only the remaining advance on a later partial liquidation', () => {
    const result = calculateLiquidationPosting({ amount: D('7500'), released: D('10000'), alreadyLiquidated: D('3000'), refunded: D('0') });
    expect(result.advanceCleared.toFixed(2)).toBe('7000.00');
    expect(result.employeePayable.toFixed(2)).toBe('500.00');
  });

  it('uses net liquidation after a withholding tax credit', () => {
    const amount = calculateLiquidationNet([
      { amount: D('12000'), entrySide: 'DEBIT' },
      { amount: D('1000'), entrySide: 'CREDIT' },
    ]);
    const posting = calculateLiquidationPosting({ amount, released: D('10000'), alreadyLiquidated: D('0'), refunded: D('0') });
    expect(posting.advanceCleared.toFixed(2)).toBe('10000.00');
    expect(posting.employeePayable.toFixed(2)).toBe('1000.00');
  });
});
