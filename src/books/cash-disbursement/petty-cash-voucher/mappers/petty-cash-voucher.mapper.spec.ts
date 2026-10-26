import { PettyCashVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { calculatePettyCashVoucherAggregates, PettyCashVoucherMapper } from './petty-cash-voucher.mapper';
import type { PettyCashVoucherWithDetails } from '../types/petty-cash-voucher-with-details.type';

describe('PettyCashVoucherMapper', () => {
  it('keeps gross, ATC, and cash released as distinct aggregates', () => {
    expect(
      calculatePettyCashVoucherAggregates([
        {
          grossAmount: new Prisma.Decimal('300.00'),
          vatAmount: new Prisma.Decimal('0'),
          atcAmount: new Prisma.Decimal('0'),
          netPayableAmount: new Prisma.Decimal('300.00'),
        },
        {
          grossAmount: new Prisma.Decimal('1000.00'),
          vatAmount: new Prisma.Decimal('0'),
          atcAmount: new Prisma.Decimal('0'),
          netPayableAmount: new Prisma.Decimal('1000.00'),
        },
        {
          grossAmount: new Prisma.Decimal('100.00'),
          vatAmount: new Prisma.Decimal('0'),
          atcAmount: new Prisma.Decimal('2.68'),
          netPayableAmount: new Prisma.Decimal('97.32'),
        },
      ]),
    ).toEqual({ grossAmount: 1400, vatAmount: 0, atcAmount: 2.68, cashReleased: 1397.32 });
  });

  it('maps fund header and detail relation fallbacks for API responses', () => {
    const mapped = PettyCashVoucherMapper.toResponseDto({
      id: 13n,
      companyId: 1,
      branchUnitId: 2,
      transactionNo: 'PCV-2026-000001',
      documentDate: new Date('2026-06-11T00:00:00.000Z'),
      partyId: 23n,
      partyCodeSnapshot: 'CUST-SNAP',
      partyNameSnapshot: 'Custodian Snapshot',
      party: { partyCodeNo: 'CUST-001', partyName: 'Custodian Name' },
      responsibilityCenterId: 43n,
      responsibilityCenterCodeSnapshot: 'OPS-SNAP',
      responsibilityCenterSnapshot: 'Ops Snapshot',
      responsibilityCenter: { code: 'OPS', name: 'Operations' },
      projectCodeSnapshot: 'PRJ',
      projectNameSnapshot: 'Project',
      projectId: 53n,
      project: { projectCode: 'PRJ-NEW', projectName: 'Renamed Project' },
      currencyCode: 'PHP',
      exchangeRate: new Prisma.Decimal('1.25'),
      amount: new Prisma.Decimal('100'),
      remarks: null,
      status: PettyCashVoucherStatus.DRAFT,
      details: [
        {
          id: 130n,
          lineNumber: 1,
          date: new Date('2026-06-12T00:00:00.000Z'),
          partyId: 24n,
          partyCodeSnapshot: '',
          partyNameSnapshot: '',
          party: { partyCodeNo: 'SUP-001', partyName: 'Supplier Name' },
          particulars: 'Meal',
          grossAmount: new Prisma.Decimal('56'),
          netOfVatAmount: new Prisma.Decimal('50'),
          netPayableAmount: new Prisma.Decimal('55'),
          vatType: 'VAT Inclusive',
          vatPercent: new Prisma.Decimal('12'),
          vatAmount: new Prisma.Decimal('6'),
          atcCode: 'ATC',
          atcRate: new Prisma.Decimal('2'),
          atcAmount: new Prisma.Decimal('1'),
          disbursementTypeId: 71n,
          disbursementTypeSnapshot: 'Meals',
          disbursementType: { name: 'Staff Meals' },
          disbursementAccountId: 72n,
          disbursementAccount: { accountCode: '5201', accountTitle: 'Meal Expenses' },
          accountCodeSnapshot: '5200',
          accountTitleSnapshot: 'Travel Expenses',
          responsibilityCenterId: 44n,
          responsibilityCenterCodeSnapshot: '',
          responsibilityCenterSnapshot: '',
          responsibilityCenter: { code: 'FIN', name: 'Finance' },
        },
      ],
      createdAt: new Date('2026-06-11T08:30:00.000Z'),
      updatedAt: new Date('2026-06-12T08:30:00.000Z'),
    } as unknown as PettyCashVoucherWithDetails);

    expect(mapped).toEqual(expect.objectContaining({ id: '13', partyCode: 'CUST-001', projectId: '53', projectCode: 'PRJ-NEW', exchangeRate: 1.25 }));
    expect(mapped.details?.[0]).toEqual(
      expect.objectContaining({
        id: '130',
        date: '2026-06-12',
        partyId: '24',
        supplierCode: 'SUP-001',
        supplierName: 'Supplier Name',
        responsibilityCenterId: '44',
        responsibilityCenterCode: 'FIN',
        responsibilityCenter: 'Finance',
        grossAmount: 56,
        netPayableAmount: 55,
        disbursementTypeId: '71',
        disbursementType: 'Staff Meals',
        disbursementTypeSnapshot: 'Meals',
        accountCodeSnapshot: '5200',
        accountTitleSnapshot: 'Travel Expenses',
      }),
    );
  });
});
