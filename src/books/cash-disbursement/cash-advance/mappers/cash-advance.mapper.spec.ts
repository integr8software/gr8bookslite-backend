import { CashAdvanceStatus, Prisma } from '#gr8neo/prisma/books';
import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import type { CashAdvanceWithPayload } from '../prisma/cash-advance.include';
import { mapCashAdvance } from './cash-advance.mapper';

describe('mapCashAdvance', () => {
  it('maps relation fallbacks, aliases, decimals, and audit labels', () => {
    const mapped = mapCashAdvance(
      {
        id: 11n,
        transactionNo: 'CA-2026-000001',
        documentDate: new Date('2026-06-11T00:00:00.000Z'),
        liquidationDueDate: new Date('2026-06-20T00:00:00.000Z'),
        partyId: 21n,
        partyCodeSnapshot: '',
        partyNameSnapshot: '',
        party: { partyCodeNo: 'EMP-001', partyName: 'Juan Dela Cruz' },
        details: [{ disbursementAccount: { accountCode: '1300', accountTitle: 'Employee Advances' }, disbursementType: { id: 101n, name: 'Cash Advance' } }],
        disbursementType: { id: 101n, name: 'Cash Advance' },
        accountCodeSnapshot: '',
        accountTitleSnapshot: '',
        responsibilityCenterId: 31n,
        responsibilityCenterSnapshot: 'Sales',
        responsibilityCenterCodeSnapshot: 'SAL',
        projectId: 41n,
        projectNameSnapshot: 'Expansion',
        projectCodeSnapshot: 'EXP',
        currencyCode: 'PHP',
        exchangeRate: new Prisma.Decimal('1.5'),
        amount: new Prisma.Decimal('2500.75'),
        remarks: null,
        status: CashAdvanceStatus.DRAFT,
        createdByUserId: null,
        createdAt: new Date('2026-06-11T08:30:00.000Z'),
        updatedByUserId: 8,
        updatedAt: new Date('2026-06-12T08:30:00.000Z'),
      } as unknown as CashAdvanceWithPayload,
      new Map([[8, 'Ana Reyes']]),
    );

    expect(mapped).toEqual(
      expect.objectContaining({
        id: '11',
        transactionNo: 'CA-2026-000001',
        documentDate: '2026-06-11',
        dueDate: '2026-06-20',
        partyId: '21',
        partyCode: 'EMP-001',
        partyName: 'Juan Dela Cruz',
        accountCode: '1300',
        accountTitle: 'Employee Advances',
        responsibilityCenterId: '31',
        responsibilityCenter: 'Sales',
        projectId: '41',
        projectRef: 'Expansion',
        exchangeRate: 1.5,
        amount: 2500.75,
        createdBy: SystemGeneratedAuditLabel,
        updatedBy: 'Ana Reyes',
      }),
    );
  });
});
