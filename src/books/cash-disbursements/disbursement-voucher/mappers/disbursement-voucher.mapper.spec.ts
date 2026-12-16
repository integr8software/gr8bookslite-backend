import { mapDisbursementVoucher } from './disbursement-voucher.mapper';
import type { DisbursementVoucherWithDetails } from '../types/disbursement-voucher-with-details.type';

describe('mapDisbursementVoucher', () => {
  const buildVoucher = () =>
    ({
      id: 42n,
      branchUnitId: 7,
      voucherNo: 'DV-0001',
      documentDate: new Date('2026-09-01T00:00:00.000Z'),
      paymentDueDate: null,
      referenceNo: null,
      referenceModule: null,
      voucherReferenceNo: null,
      invoiceReferenceNo: null,
      paymentMethod: 'CASH',
      disbursementType: null,
      paymentDetails: null,
      attachments: null,
      partyId: null,
      partyCodeSnapshot: null,
      partyNameSnapshot: null,
      creditAccountId: null,
      projectCode: null,
      projectName: null,
      preparedBy: null,
      currencyCode: 'PHP',
      exchangeRate: 1,
      amount: 250,
      remarks: null,
      status: 'DRAFT',
      createdByUserId: null,
      createdAt: new Date('2026-09-01T00:00:00.000Z'),
      updatedByUserId: null,
      updatedAt: null,
      party: null,
      creditAccount: null,
      details: [
        {
          id: 1n,
          lineNumber: 1,
          accountId: null,
          accountCodeSnapshot: '6100',
          accountTitleSnapshot: 'Expense',
          particulars: null,
          remarks: null,
          debit: 250,
          credit: 0,
          grossAmount: 250,
          netOfVatAmount: 250,
          vatType: null,
          vatCode: null,
          vatPercent: 0,
          vatAmount: 0,
          atcCode: null,
          atcRate: 0,
          atcAmount: 0,
          netPayableAmount: 250,
          partyId: null,
          partyCodeSnapshot: null,
          partyNameSnapshot: null,
          responsibilityCenterId: null,
          responsibilityCenterSnapshot: null,
          referenceId: null,
          checkDate: null,
          checkNo: null,
          checkStatus: null,
          account: null,
          party: null,
          responsibilityCenter: null,
        },
        {
          id: 2n,
          lineNumber: 2,
          accountId: null,
          accountCodeSnapshot: null,
          accountTitleSnapshot: 'Cash on Hand',
          generatedKind: 'credit',
          particulars: null,
          remarks: null,
          debit: 0,
          credit: 250,
          grossAmount: 0,
          netOfVatAmount: 0,
          vatType: null,
          vatCode: null,
          vatPercent: 0,
          vatAmount: 0,
          atcCode: null,
          atcRate: 0,
          atcAmount: 0,
          netPayableAmount: 0,
          partyId: null,
          partyCodeSnapshot: null,
          partyNameSnapshot: null,
          responsibilityCenterId: null,
          responsibilityCenterSnapshot: null,
          referenceId: null,
          checkDate: null,
          checkNo: null,
          checkStatus: null,
          account: null,
          party: null,
          responsibilityCenter: null,
        },
      ],
      journalEntries: [
        {
          id: 1n,
          jeno: 83n,
          referenceType: 'CV',
          referenceId: 42n,
          lineNumber: 1,
          accountId: null,
          accountCodeSnapshot: '6100',
          accountTitleSnapshot: 'Expense',
          currencyCode: 'PHP',
          exchangeRate: 1,
          particulars: null,
          debit: 100,
          credit: 0,
          vatType: null,
          atcCode: null,
          partyCodeSnapshot: null,
          partyNameSnapshot: null,
          responsibilityCenterId: null,
          responsibilityCenterSnapshot: null,
          refNo: null,
        },
      ],
    }) as unknown as DisbursementVoucherWithDetails;

  it('maps voucher defaults and excludes generated credit lines from totals', () => {
    const result = mapDisbursementVoucher(buildVoucher(), new Map());

    expect(result.paymentDueDate).toBe('2026-09-01');
    expect(result.journalEntryNo).toBe('83');
    expect(result.paymentDetails).toEqual(expect.objectContaining({ bankName: '' }));
    expect(result.attachments).toEqual([]);
    expect(result.amount).toBe(250);
    expect(result.netPayableAmount).toBe(250);
    expect(result.grossAmount).toBe(250);
  });

  it('reads check status from check releases, not the stored detail value', () => {
    const voucher = buildVoucher();
    voucher.paymentDetails = { checkNo: 'H-100', checkStatus: '' };
    voucher.details[0].checkNo = ' m-200 ';
    voucher.details[0].checkStatus = 'stale';
    voucher.details[1].checkNo = 'M-300';
    voucher.checkReleases = [{ checkNo: 'M-200', status: 'RELEASED' }];

    const result = mapDisbursementVoucher(voucher, new Map());

    expect(result.paymentDetails).toEqual(expect.objectContaining({ checkNo: 'H-100', checkStatus: 'Unreleased' }));
    expect(result.details.map((detail) => detail.checkStatus)).toEqual(['Released', 'Unreleased']);
    expect(result.lineEntries.map((detail) => detail.checkStatus)).toEqual(['Released', 'Unreleased']);
  });
});
