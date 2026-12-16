import { BadRequestException } from '@nestjs/common';
import {
  getGeneratedLineKind,
  derivePaymentVoucherSourceModule,
  getPaymentVoucherLineSourceReferenceNo,
  parsePaymentVoucherLineSource,
  resolvePaymentVoucherSourceLinks,
  resolvePaymentVoucherSourceModule,
} from './payment-voucher-source';

describe('payment voucher source links', () => {
  it('parses the one typed source id a line carries', () => {
    expect(parsePaymentVoucherLineSource({ requestForPaymentDetailId: '34' })).toMatchObject({ requestForPaymentDetailId: 34n, cashAdvanceId: null });
    expect(parsePaymentVoucherLineSource({})).toMatchObject({ accountsPayableVoucherId: null, journalEntryDetailId: null });
  });

  it('rejects a line that names two sources', () => {
    expect(() => parsePaymentVoucherLineSource({ cashAdvanceId: '1', pettyCashReplenishmentId: '2' })).toThrow(BadRequestException);
  });

  it('rejects a non-numeric id instead of parsing reference text', () => {
    expect(() => parsePaymentVoucherLineSource({ requestForPaymentDetailId: 'RFP-DETAIL:34' })).toThrow(BadRequestException);
  });

  it('derives one Copy From module per voucher and rejects mixed modules on save', () => {
    const apvLine = parsePaymentVoucherLineSource({ accountsPayableVoucherId: '5' });
    const blankLine = parsePaymentVoucherLineSource({});
    expect(resolvePaymentVoucherSourceModule([apvLine, blankLine])).toBe('ACCOUNTS_PAYABLE_VOUCHER');
    expect(resolvePaymentVoucherSourceModule([blankLine])).toBeNull();
    expect(() => resolvePaymentVoucherSourceModule([apvLine, parsePaymentVoucherLineSource({ cashAdvanceId: '7' })])).toThrow(
      'A voucher can copy from one source module only.',
    );
  });

  it('treats a reimbursement as its own module and keeps its lines unlinked', () => {
    expect(resolvePaymentVoucherSourceModule([parsePaymentVoucherLineSource({})], 9n)).toBe('CASH_ADVANCE_REIMBURSEMENT');
    expect(() => resolvePaymentVoucherSourceModule([parsePaymentVoucherLineSource({ cashAdvanceId: '9' })], 9n)).toThrow(BadRequestException);
    expect(derivePaymentVoucherSourceModule([{ cashAdvanceId: 9n }], 9n)).toBe('CASH_ADVANCE_REIMBURSEMENT');
  });

  it('derives the header origin links from the lines, only when one document is copied', async () => {
    const tx = { requestForPaymentDetail: { findMany: jest.fn().mockResolvedValue([{ requestForPaymentId: 4n }, { requestForPaymentId: 4n }]) } };
    const oneApv = [parsePaymentVoucherLineSource({ accountsPayableVoucherId: '11' }), parsePaymentVoucherLineSource({ accountsPayableVoucherId: '11' })];
    await expect(resolvePaymentVoucherSourceLinks(tx as never, 7, oneApv)).resolves.toMatchObject({ accountsPayableVoucherId: 11n, requestForPaymentId: null });
    expect(tx.requestForPaymentDetail.findMany).not.toHaveBeenCalled();

    const twoApvs = [parsePaymentVoucherLineSource({ accountsPayableVoucherId: '11' }), parsePaymentVoucherLineSource({ accountsPayableVoucherId: '12' })];
    await expect(resolvePaymentVoucherSourceLinks(tx as never, 7, twoApvs)).resolves.toMatchObject({ accountsPayableVoucherId: null });

    const rfpLines = [parsePaymentVoucherLineSource({ requestForPaymentDetailId: '1' }), parsePaymentVoucherLineSource({ requestForPaymentDetailId: '2' })];
    await expect(resolvePaymentVoucherSourceLinks(tx as never, 7, rfpLines)).resolves.toMatchObject({ requestForPaymentId: 4n });
  });

  it('uses the reimbursed Cash Advance as the header origin', async () => {
    const tx = { requestForPaymentDetail: { findMany: jest.fn() } };
    await expect(resolvePaymentVoucherSourceLinks(tx as never, 7, [], 9n)).resolves.toMatchObject({ cashAdvanceId: 9n });
  });

  it('shows the linked document number as the line reference (no stored line text)', () => {
    expect(getPaymentVoucherLineSourceReferenceNo({ accountsPayableVoucher: { transactionNo: 'APV-1' } })).toBe('APV-1');
    expect(getPaymentVoucherLineSourceReferenceNo({ requestForPaymentDetail: { requestForPayment: { transactionNo: 'RFP-7' } } })).toBe('RFP-7');
    expect(getPaymentVoucherLineSourceReferenceNo({ journalEntryDetail: { journalEntryHeader: { referenceNo: 'JV-3' } } })).toBe('JV-3');
    expect(getPaymentVoucherLineSourceReferenceNo({})).toBeNull();
  });
});

describe('getGeneratedLineKind', () => {
  it('reads the generated kind from the auto id and ignores user rows', () => {
    expect(getGeneratedLineKind('auto-input-vat-12')).toBe('input-vat');
    expect(getGeneratedLineKind('auto-ewt-3')).toBe('ewt');
    expect(getGeneratedLineKind('auto-credit-current')).toBe('credit');
    expect(getGeneratedLineKind('auto-payment-credit-current')).toBe('payment-credit');
    expect(getGeneratedLineKind('auto-expense-9')).toBeNull();
    expect(getGeneratedLineKind('15')).toBeNull();
    expect(getGeneratedLineKind(undefined)).toBeNull();
  });
});
