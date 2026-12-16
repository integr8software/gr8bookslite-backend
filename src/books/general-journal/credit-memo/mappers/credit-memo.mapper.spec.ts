import { CreditMemoStatus, Prisma } from '#gr8neo/prisma/books';
import { mapCreditMemo, mapCreditMemoListItem } from './credit-memo.mapper';
import type { CreditMemoWithEntries, CreditMemoWithRelations } from '../types/credit-memo-with-entries.type';

describe('credit-memo.mapper', () => {
  const baseMemo: CreditMemoWithRelations = {
    id: 101n,
    companyId: 1,
    branchUnitId: 2,
    transactionNo: 'CM-2026-0001',
    documentDate: new Date('2026-09-15T00:00:00Z'),
    partyId: 10n,
    partyCodeSnapshot: 'CUST01',
    partyNameSnapshot: 'Customer Corp',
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
    creditMemoType: 'Returns & Allowances',
    remarks: 'Test memo remarks',
    currencyCode: 'PHP',
    exchangeRate: new Prisma.Decimal(1),
    totalAmount: new Prisma.Decimal(1500),
    status: CreditMemoStatus.DRAFT,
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

  describe('mapCreditMemoListItem', () => {
    it('maps list item properly', () => {
      const result = mapCreditMemoListItem(baseMemo);

      expect(result).toEqual({
        id: '101',
        branchUnitId: 2,
        transactionNo: 'CM-2026-0001',
        documentDate: '2026-09-15',
        partyCode: 'CUST01',
        partyName: 'Customer Corp',
        rcCode: 'HO',
        rcName: 'Head Office',
        projectId: '5',
        projectCode: 'PRJ-01',
        projectName: 'Main Project',
        creditDebitTypeId: '3',
        creditMemoType: 'Returns & Allowances',
        remarks: 'Test memo remarks',
        currencyCode: 'PHP',
        exchangeRate: 1,
        totalAmount: 1500,
        status: CreditMemoStatus.DRAFT,
        createdAt: '2026-09-15T00:00:00.000Z',
        updatedAt: '2026-09-15T01:00:00.000Z',
      });
    });

    it('handles null project and optional snapshot fields', () => {
      const memoWithoutProject: CreditMemoWithRelations = {
        ...baseMemo,
        projectId: null,
        project: null,
        rcCodeSnapshot: null,
        rcNameSnapshot: null,
        remarks: null,
      };

      const result = mapCreditMemoListItem(memoWithoutProject);
      expect(result.projectId).toBeNull();
      expect(result.projectCode).toBeNull();
      expect(result.projectName).toBeNull();
      expect(result.rcCode).toBeNull();
      expect(result.rcName).toBeNull();
      expect(result.remarks).toBeNull();
    });
  });

  describe('mapCreditMemo', () => {
    it('maps full credit memo with journal entries and resolved audit users', () => {
      const userNames = new Map<number, string>([
        [10, 'John Doe'],
        [11, 'Jane Smith'],
      ]);

      const memoWithEntries: CreditMemoWithEntries = {
        ...baseMemo,
        journalEntries: [
          {
            id: 201n,
            lineNumber: 1,
            accountId: 301n,
            accountCodeSnapshot: '401010',
            accountTitleSnapshot: 'Sales Returns',
            particulars: 'Return of goods',
            partyCodeSnapshot: 'CUST01',
            partyNameSnapshot: 'Customer Corp',
            responsibilityCenterId: 10n,
            responsibilityCenterSnapshot: 'Head Office',
            refNo: 'INV-1001',
            vatType: 'VAT',
            atcCode: 'WI158',
            debit: new Prisma.Decimal(1500),
            credit: new Prisma.Decimal(0),
          } as unknown as CreditMemoWithEntries['journalEntries'][0],
        ],
      };

      const result = mapCreditMemo(memoWithEntries, userNames);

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
        accountCode: '401010',
        accountTitle: 'Sales Returns',
        particulars: 'Return of goods',
        partyCode: 'CUST01',
        partyName: 'Customer Corp',
        responsibilityCenterId: '10',
        responsibilityCenter: 'Head Office',
        refNo: 'INV-1001',
        vatType: 'VAT',
        atcCode: 'WI158',
        debit: 1500,
        credit: 0,
      });
    });
  });
});
