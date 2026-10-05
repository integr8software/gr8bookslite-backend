import { BadRequestException } from '@nestjs/common';
import { assertDraftCanBeDeleted, assertTransactionStatusChange } from './transaction-status-policy';

describe('cash disbursement status policy', () => {
  it('keeps posted transactions unchanged even when their visible status is not POSTED', () => {
    const postedApproval = { status: 'APPROVED' as const, postedAt: new Date() };
    expect(() => assertTransactionStatusChange(postedApproval, 'CANCELLED')).toThrow(BadRequestException);
    expect(() => assertTransactionStatusChange(postedApproval, 'FOR_APPROVAL')).toThrow(BadRequestException);
    expect(() => assertTransactionStatusChange({ status: 'SAVED', postedAt: new Date() }, 'CANCELLED')).toThrow(BadRequestException);
    expect(() => assertDraftCanBeDeleted(postedApproval)).toThrow(BadRequestException);
  });

  it('separates deleting a Draft from cancelling a submitted record', () => {
    expect(() => assertDraftCanBeDeleted({ status: 'DRAFT' })).not.toThrow();
    expect(() => assertTransactionStatusChange({ status: 'DRAFT' }, 'CANCELLED')).toThrow(BadRequestException);
    expect(() => assertDraftCanBeDeleted({ status: 'FOR_APPROVAL' })).toThrow(BadRequestException);
    expect(() => assertTransactionStatusChange({ status: 'FOR_APPROVAL' }, 'CANCELLED')).not.toThrow();
  });

  it('allows eligible backward review paths and blocks direct uncancel', () => {
    expect(() => assertTransactionStatusChange({ status: 'APPROVED' }, 'FOR_APPROVAL')).not.toThrow();
    expect(() => assertTransactionStatusChange({ status: 'DISAPPROVED' }, 'DRAFT')).not.toThrow();
    expect(() => assertTransactionStatusChange({ status: 'DISAPPROVED' }, 'FOR_APPROVAL')).not.toThrow();
    expect(() => assertTransactionStatusChange({ status: 'CANCELLED' }, 'DRAFT')).toThrow(BadRequestException);
  });
});
