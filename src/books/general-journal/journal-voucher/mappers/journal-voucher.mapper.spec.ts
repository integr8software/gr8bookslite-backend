import { JournalVoucherStatus } from '#gr8neo/prisma/books';
import { mapJournalVoucher, mapJournalVoucherListItem } from './journal-voucher.mapper';
import type { JournalVoucherListRow, JournalVoucherWithEntries } from '../types/journal-voucher-with-entries.type';

describe('mapJournalVoucherListItem', () => {
  it('includes the audit users alongside their dates', () => {
    const voucher = {
      id: 1n,
      branchUnitId: 1,
      transactionNo: 'JV-0001',
      documentDate: new Date('2026-10-24'),
      remarks: null,
      currencyCode: 'PHP',
      exchangeRate: 1,
      totalDebit: 100,
      totalCredit: 100,
      status: JournalVoucherStatus.POSTED,
      createdByUserId: 1,
      updatedByUserId: 2,
      createdAt: new Date('2026-10-24'),
      updatedAt: new Date('2026-10-25'),
    } as unknown as JournalVoucherListRow;

    expect(
      mapJournalVoucherListItem(
        voucher,
        new Map([
          [1, 'Creator'],
          [2, 'Editor'],
        ]),
      ),
    ).toMatchObject({
      createdBy: 'Creator',
      updatedBy: 'Editor',
      createdAt: '2026-10-24T00:00:00.000Z',
      updatedAt: '2026-10-25T00:00:00.000Z',
    });
  });
});

describe('mapJournalVoucher', () => {
  it('returns incomplete draft rows so they can be continued in the form', () => {
    const voucher = {
      id: 1n,
      companyId: 1,
      branchUnitId: 1,
      transactionNo: 'JV-0001',
      documentDate: new Date('2026-10-24'),
      remarks: null,
      sourceDetails: [],
      draftLines: [{ lineNumber: 1, accountCode: '', accountTitle: '', debit: 0, credit: 0 }],
      currencyCode: 'PHP',
      exchangeRate: 1,
      totalDebit: 0,
      totalCredit: 0,
      status: JournalVoucherStatus.DRAFT,
      journalEntries: [],
      createdByUserId: null,
      updatedByUserId: null,
      submittedByUserId: null,
      submittedAt: null,
      postedByUserId: null,
      postedAt: null,
      disapprovedByUserId: null,
      disapprovedAt: null,
      cancelledByUserId: null,
      cancelledAt: null,
      createdAt: new Date('2026-10-24'),
      updatedAt: new Date('2026-10-24'),
    } as unknown as JournalVoucherWithEntries;

    expect(mapJournalVoucher(voucher, new Map()).lines).toEqual([{ id: 'draft-1', lineNumber: 1, accountCode: '', accountTitle: '', debit: 0, credit: 0 }]);
  });
});
