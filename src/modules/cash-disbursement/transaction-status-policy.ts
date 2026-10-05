import { BadRequestException } from '@nestjs/common';

type TransactionStatus = 'DRAFT' | 'FOR_APPROVAL' | 'APPROVED' | 'SAVED' | 'POSTED' | 'DISAPPROVED' | 'CANCELLED' | 'CLOSED';

type StatusRecord = {
  status: TransactionStatus;
  postedAt?: Date | null;
};

const allowedTransitions: Record<TransactionStatus, readonly TransactionStatus[]> = {
  DRAFT: ['FOR_APPROVAL', 'APPROVED', 'SAVED', 'POSTED'],
  FOR_APPROVAL: ['DRAFT', 'APPROVED', 'SAVED', 'POSTED', 'DISAPPROVED', 'CANCELLED'],
  APPROVED: ['FOR_APPROVAL', 'CANCELLED'],
  SAVED: ['FOR_APPROVAL', 'CANCELLED'],
  POSTED: ['CANCELLED'],
  DISAPPROVED: ['DRAFT', 'FOR_APPROVAL', 'CANCELLED'],
  CANCELLED: [],
  CLOSED: [],
};

export function assertTransactionStatusChange(record: StatusRecord, target: TransactionStatus): void {
  if (record.status === target) return;
  if (record.status === 'POSTED' || record.postedAt) {
    throw new BadRequestException(
      target === 'CANCELLED'
        ? 'Cannot cancel: this transaction is already posted.'
        : 'Cannot change status: this transaction is already posted.',
    );
  }
  if (target === 'CANCELLED' && record.status === 'DRAFT') {
    throw new BadRequestException('Cannot cancel a draft. Use Delete Draft instead.');
  }
  if (target === 'CANCELLED') {
    if (!allowedTransitions[record.status]?.includes('CANCELLED')) {
      throw new BadRequestException('Cannot cancel: this transaction is already posted.');
    }
    return;
  }
  if (!allowedTransitions[record.status]?.includes(target)) {
    throw new BadRequestException(`Cannot change status from ${record.status} to ${target}.`);
  }
}

export function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== 'DRAFT' || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}
