import { Prisma, RevolvingFundReplenishmentStatus } from '@prisma/client';
import { RevolvingFundReplenishmentMapper } from './revolving-fund-replenishment.mapper';
import type { RevolvingFundReplenishmentWithDetails } from '../types/revolving-fund-replenishment-with-details.type';

describe('RevolvingFundReplenishmentMapper', () => {
  it('maps replenishment header and revolving-fund line aliases for API responses', () => {
    const mapped = RevolvingFundReplenishmentMapper.toResponseDto({
      id: 16n,
      companyId: 1,
      branchUnitId: 2,
      transactionNo: 'RFR-2026-000001',
      documentDate: new Date('2026-06-11T00:00:00.000Z'),
      partyId: 29n,
      partyCodeSnapshot: '',
      partyNameSnapshot: '',
      party: { partyCodeNo: 'EMP-001', partyName: 'Employee Name' },
      projectId: 36n,
      projectCodeSnapshot: 'PRJ',
      projectNameSnapshot: 'Project',
      project: { projectCode: 'PRJ-NEW', projectName: 'Renamed Project' },
      responsibilityCenterId: 49n,
      responsibilityCenterCodeSnapshot: '',
      responsibilityCenterSnapshot: '',
      responsibilityCenter: { code: 'OPS', name: 'Operations' },
      projectCode: 'PRJ',
      projectName: 'Project',
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal('1.25'),
      amount: new Prisma.Decimal('100'),
      remarks: null,
      status: RevolvingFundReplenishmentStatus.DRAFT,
      details: [
        {
          id: 160n,
          lineNumber: 1,
          revolvingFundDate: new Date('2026-06-12T00:00:00.000Z'),
          revolvingFundNo: 'RF-1',
          supplierPartyId: 30n,
          supplierCodeSnapshot: '',
          supplierNameSnapshot: '',
          supplierParty: { partyCodeNo: 'SUP-001', partyName: 'Supplier Name' },
          particulars: 'Supplies',
          expenseTypeId: 93n,
          expenseTypeSnapshot: 'Office Supplies Expense',
          expenseType: { name: 'Office Supplies Expense' },
          expenseAccountId: 94n,
          accountCodeSnapshot: '5202',
          accountTitleSnapshot: 'Office Supplies',
          remarks: null,
          grossAmount: new Prisma.Decimal('50'),
          netAmount: new Prisma.Decimal('50'),
          vatType: 'VAT Inclusive',
          vatPercent: new Prisma.Decimal('12'),
          vatAmount: new Prisma.Decimal('6'),
          ewtCode: 'EWT',
          ewtPercent: new Prisma.Decimal('2'),
          ewtAmount: new Prisma.Decimal('1'),
          netPayableAmount: new Prisma.Decimal('55'),
          responsibilityCenterId: 50n,
          responsibilityCenterCodeSnapshot: '',
          responsibilityCenterSnapshot: '',
          responsibilityCenter: { code: 'FIN', name: 'Finance' },
        },
      ],
      createdAt: new Date('2026-06-11T08:30:00.000Z'),
      updatedAt: new Date('2026-06-12T08:30:00.000Z'),
    } as unknown as RevolvingFundReplenishmentWithDetails);

    expect(mapped).toEqual(expect.objectContaining({ id: '16', partyCode: 'EMP-001', projectId: '36', projectCode: 'PRJ-NEW' }));
    expect(mapped.details?.[0]).toEqual(
      expect.objectContaining({
        id: '160',
        revolvingFundDate: '2026-06-12',
        date: '2026-06-12',
        revolvingFundNo: 'RF-1',
        voucherNo: 'RF-1',
        supplierCode: 'SUP-001',
        supplierName: 'Supplier Name',
        expenseTypeId: '93',
        expenseTypeSnapshot: 'Office Supplies Expense',
        expenseAccountId: '94',
        accountCodeSnapshot: '5202',
        accountTitleSnapshot: 'Office Supplies',
        responsibilityCenterCode: 'FIN',
        responsibilityCenter: 'Finance',
      }),
    );
  });
});
