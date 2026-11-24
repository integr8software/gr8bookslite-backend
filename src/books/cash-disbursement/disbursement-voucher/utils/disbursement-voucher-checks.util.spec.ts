import { listDisbursementVoucherChecks } from './disbursement-voucher-checks.util';

const line = (overrides: Record<string, unknown>) => ({
  accountId: 500n,
  checkNo: null,
  checkDate: null,
  credit: 0,
  debit: 0,
  netPayableAmount: 0,
  partyNameSnapshot: null,
  ...overrides,
});

describe('listDisbursementVoucherChecks', () => {
  const voucher = {
    amount: '1200.00',
    documentDate: new Date('2026-11-20T00:00:00.000Z'),
    creditAccountId: 900n,
    partyNameSnapshot: 'Ana Custodian',
    details: [] as ReturnType<typeof line>[],
  };

  it('returns the header check of a single-check DV with the DV amount', () => {
    expect(listDisbursementVoucherChecks({ ...voucher, paymentDetails: { checkNo: '000123', bankName: 'BDO' } })).toEqual([
      { checkNo: '000123', checkDate: '2026-11-20', bankName: 'BDO', payee: 'Ana Custodian', amount: 1200 },
    ]);
  });

  it('returns nothing when the DV has no check', () => {
    expect(listDisbursementVoucherChecks({ ...voucher, paymentDetails: { checkNo: '' } })).toEqual([]);
    expect(listDisbursementVoucherChecks({ ...voucher, paymentDetails: null })).toEqual([]);
  });

  it('groups multi-check lines by check number and uses the bank credit as the check amount', () => {
    const result = listDisbursementVoucherChecks({
      ...voucher,
      paymentDetails: { isMultiCheckNumber: true, bankName: 'BPI' },
      details: [
        line({ checkNo: '1001', debit: 700, netPayableAmount: 690, partyNameSnapshot: 'Supplier A' }),
        line({ checkNo: '1001', accountId: 900n, credit: 690 }),
        line({ checkNo: '1002', debit: 500, netPayableAmount: 500, partyNameSnapshot: 'Supplier B', checkDate: new Date('2026-11-25T00:00:00.000Z') }),
        line({ checkNo: '', debit: 10 }),
      ],
    });
    expect(result).toEqual([
      { checkNo: '1001', checkDate: '2026-11-20', bankName: 'BPI', payee: 'Supplier A', amount: 690 },
      // No bank line carries 1002, so its amount is the net payable of its debit lines.
      { checkNo: '1002', checkDate: '2026-11-25', bankName: 'BPI', payee: 'Supplier B', amount: 500 },
    ]);
  });
});
