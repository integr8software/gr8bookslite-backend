import { DebitMemoStatus, Prisma } from '#gr8neo/prisma/books';
import { mapDebitMemo, mapDebitMemoListItem } from './debit-memo.mapper';
import type { DebitMemoWithEntries, DebitMemoWithRelations } from '../types/debit-memo-with-entries.type';

describe('debit-memo.mapper', () => {
  const baseMemo: DebitMemoWithRelations = {
    id: 101n,
    companyId: 1,
    branchUnitId: 2,
    transactionNo: 'DM-2026-0001',
    documentDate: new Date('2026-09-15T00:00:00Z'),
    partyId: 10n,
    partyCodeSnapshot: 'SUPP01',
    partyNameSnapshot: 'Supplier Corp',
    responsibilityCenterId: 20n,
    rcCodeSnapshot: 'HO',
    rcNameSnapshot: 'Head Office',
    projectId: 5n,
    project: {
      id: 5n,
      projectCode: 'PRJ-01',
      projectName: 'Main Project',
    },
    creditDebitTypeId: 3n,
    debitMemoType: 'Price Adjustment',
    remarks: 'Test debit memo remarks',
    currencyCode: 'PHP',
    exchangeRate: new Prisma.Decimal(1),
    totalAmount: new Prisma.Decimal(2500),
    status: DebitMemoStatus.DRAFT,
    createdByUserId: 10,
    updatedByUserId: 11,
    submittedByUserId: 10,
    submittedAt: new Date('2026-09-15T01:00:00Z'),
    postedByUserId: null,
    postedAt: null,
    disapprovedByUserId: null,
    disapprovedAt: null,
    cancelledByUserId: null,
    cancelledAt: null,
    createdAt: new Date('2026-09-15T00:00:00Z'),
    updatedAt: new Date('2026-09-15T01:00:00Z'),
  };

  describe('mapDebitMemoListItem', () => {
    it('maps list item properly', () => {
      const result = mapDebitMemoListItem(baseMemo);

      expect(result).toEqual({
        id: '101',
        branchUnitId: 2,
        transactionNo: 'DM-2026-0001',
        documentDate: '2026-09-15',
        partyCode: 'SUPP01',
        partyName: 'Supplier Corp',
        rcCode: 'HO',
        rcName: 'Head Office',
        projectId: '5',
        projectCode: 'PRJ-01',
        projectName: 'Main Project',
        creditDebitTypeId: '3',
        debitMemoType: 'Price Adjustment',
        remarks: 'Test debit memo remarks',
        currencyCode: 'PHP',
        exchangeRate: 1,
        totalAmount: 2500,
        status: DebitMemoStatus.DRAFT,
        createdAt: '2026-09-15T00:00:00.000Z',
        updatedAt: '2026-09-15T01:00:00.000Z',
      });
    });

    it('handles null project and optional snapshot fields', () => {
      const memoWithoutProject: DebitMemoWithRelations = {
        ...baseMemo,
        projectId: null,
        project: null,
        rcCodeSnapshot: null,
        rcNameSnapshot: null,
        remarks: null,
      };

      const result = mapDebitMemoListItem(memoWithoutProject);
      expect(result.projectId).toBeNull();
      expect(result.projectCode).toBeNull();
      expect(result.projectName).toBeNull();
      expect(result.rcCode).toBeNull();
      expect(result.rcName).toBeNull();
      expect(result.remarks).toBeNull();
    });
  });

  describe('mapDebitMemo', () => {
    it('maps full debit memo with journal entries and resolved audit users', () => {
      const userNames = new Map<number, string>([
        [10, 'John Doe'],
        [11, 'Jane Smith'],
      ]);

      const memoWithEntries: DebitMemoWithEntries = {
        ...baseMemo,
        journalEntries: [
          {
            id: 201n,
            lineNumber: 1,
            accountId: 301n,
            accountCodeSnapshot: '201010',
            accountTitleSnapshot: 'Accounts Payable',
            particulars: 'Debit adjustment',
            partyCodeSnapshot: 'SUPP01',
            partyNameSnapshot: 'Supplier Corp',
            responsibilityCenterId: 10n,
            responsibilityCenterSnapshot: 'Head Office',
            refNo: 'APV-1001',
            vatType: 'VAT',
            atcCode: 'WI158',
            debit: new Prisma.Decimal(2500),
            credit: new Prisma.Decimal(0),
          } as unknown as DebitMemoWithEntries['journalEntries'][0],
        ],
      };

      const result = mapDebitMemo(memoWithEntries, userNames);

      expect(result.id).toBe('101');
      expect(result.createdBy).toBe('John Doe');
      expect(result.updatedBy).toBe('Jane Smith');
      expect(result.submittedBy).toBe('John Doe');
      expect(result.postedBy).toBeNull();
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]).toEqual({
        id: '201',
        lineNumber: 1,
        accountId: '301',
        accountCode: '201010',
        accountTitle: 'Accounts Payable',
        particulars: 'Debit adjustment',
        partyCode: 'SUPP01',
        partyName: 'Supplier Corp',
        responsibilityCenterId: '10',
        responsibilityCenter: 'Head Office',
        refNo: 'APV-1001',
        vatType: 'VAT',
        atcCode: 'WI158',
        debit: 2500,
        credit: 0,
      });
    });
  });
});
