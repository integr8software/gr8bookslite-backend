import { getAccountsPayableVoucherDetailGrossAmount, getAccountsPayableVoucherDetailTotals } from './accounts-payable-voucher-totals.util';

describe('APV detail gross amount', () => {
  it('uses the computed Gross Amount, not the entered Amount, under Gross Up', () => {
    expect(getAccountsPayableVoucherDetailGrossAmount({ amount: 1000, grossAmount: 1020.41 })).toBe(1020.41);
  });

  it('falls back to amount for payloads from older clients that sent the gross as amount', () => {
    expect(getAccountsPayableVoucherDetailGrossAmount({ amount: 1500 })).toBe(1500);
  });

  it('totals gross amounts from grossAmount', () => {
    const totals = getAccountsPayableVoucherDetailTotals([
      { amount: 1000, grossAmount: 1020.41, netAmount: 911.08, totalAmountDue: 1000 },
      { amount: 500, netAmount: 446.43, totalAmountDue: 495.54 },
    ] as never);
    expect(totals.grossAmount).toBe(1520.41);
  });
});
