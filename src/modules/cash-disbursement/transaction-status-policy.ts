import { BadRequestException } from '@nestjs/common';

type TransactionStatus =
  | 'DRAFT'
  | 'FOR_APPROVAL'
  | 'APPROVED'
  | 'SAVED'
  | 'POSTED'
  | 'DISAPPROVED'
  | 'CANCELLED'
  | 'CLOSED';

type StatusRecord = {
  status: TransactionStatus;
  postedAt?: Date | null;
};

const allowedTransitions: Record<TransactionStatus, readonly TransactionStatus[]> = {
  DRAFT: ['FOR_APPROVAL', 'APPROVED', 'SAVED', 'POSTED'],
  FOR_APPROVAL: ['DRAFT', 'APPROVED', 'SAVED', 'POSTED', 'DISAPPROVED', 'CANCELLED'],
  APPROVED: ['FOR_APPROVAL', 'CANCELLED'],
  SAVED: [],
  POSTED: [],
  DISAPPROVED: ['DRAFT', 'FOR_APPROVAL', 'CANCELLED'],
  CANCELLED: [],
  CLOSED: [],
};

export function assertTransactionStatusChange(record: StatusRecord, target: TransactionStatus): void {
  if (record.status === target) return;
  if (record.postedAt || record.status === 'POSTED' || record.status === 'SAVED') {
    throw new BadRequestException('Cannot change status: this transaction is already posted.');
  }
  if (!allowedTransitions[record.status].includes(target)) {
    throw new BadRequestException(`Cannot change status from ${record.status} to ${target}.`);
  }
}

export function assertDraftCanBeDeleted(record: StatusRecord): void {
  if (record.status !== 'DRAFT' || record.postedAt) {
    throw new BadRequestException('Only an unposted Draft can be deleted.');
  }
}
