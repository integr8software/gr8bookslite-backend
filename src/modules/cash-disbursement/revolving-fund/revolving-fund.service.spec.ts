import { BadRequestException } from '@nestjs/common';
import { Prisma, RevolvingFundStatus } from '@prisma/client';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PrismaService } from '../../../prisma/prisma.service';
import { RevolvingFundService } from './revolving-fund.service';

type RevolvingFundServiceInternals = {
  isSubmittedStatus: (status: RevolvingFundStatus) => boolean;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: RevolvingFundStatus) => Promise<RevolvingFundStatus>;
  assertRevolvingFundReady: (record: {
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    accountCodeSnapshot: string | null;
    accountTitleSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      supplierNameSnapshot: string | null;
      grossAmount: Prisma.Decimal;
      amount: Prisma.Decimal;
    }>;
  }) => void;
};

describe('RevolvingFundService', () => {
  const service = new RevolvingFundService({} as PrismaService, {} as CompanyCurrencyService) as unknown as RevolvingFundServiceInternals;

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(RevolvingFundStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(RevolvingFundStatus.POSTED)).toBe(true);
    expect(service.isSubmittedStatus(RevolvingFundStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(RevolvingFundStatus.CANCELLED)).toBe(false);
  });

  it('requires party, account, positive amount, and one valid detail before submission', () => {
    expect(() =>
      service.assertRevolvingFundReady({
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        accountCodeSnapshot: '1010',
        accountTitleSnapshot: 'Revolving Fund',
        amount: new Prisma.Decimal('100'),
        details: [{ supplierNameSnapshot: 'Supplier', grossAmount: new Prisma.Decimal('50'), amount: new Prisma.Decimal('50') }],
      }),
    ).not.toThrow();

    expect(() =>
      service.assertRevolvingFundReady({
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        accountCodeSnapshot: '1010',
        accountTitleSnapshot: 'Revolving Fund',
        amount: new Prisma.Decimal('0'),
        details: [{ supplierNameSnapshot: 'Supplier', grossAmount: new Prisma.Decimal('50'), amount: new Prisma.Decimal('50') }],
      }),
    ).toThrow(BadRequestException);
  });

  it('keeps FOR_APPROVAL status only when an active approval workflow exists', async () => {
    const prismaWithWorkflow = {
      approvalRule: {
        findFirst: jest.fn().mockResolvedValue({ id: 'rule-rf-1' }),
      },
    } as unknown as PrismaService;
    const serviceWithWorkflow = new RevolvingFundService(prismaWithWorkflow, {} as CompanyCurrencyService) as unknown as RevolvingFundServiceInternals;

    const prismaWithoutWorkflow = {
      approvalRule: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;
    const serviceWithoutWorkflow = new RevolvingFundService(prismaWithoutWorkflow, {} as CompanyCurrencyService) as unknown as RevolvingFundServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RevolvingFundStatus.FOR_APPROVAL)).resolves.toBe(RevolvingFundStatus.FOR_APPROVAL);
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, RevolvingFundStatus.FOR_APPROVAL)).resolves.toBe(RevolvingFundStatus.POSTED);
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RevolvingFundStatus.DRAFT)).resolves.toBe(RevolvingFundStatus.DRAFT);
  });

  it('includes the source expense type in replenishment Copy From details', async () => {
    const prisma = {
      revolvingFund: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 1n,
            transactionNo: 'RF-000001',
            documentDate: new Date('2026-09-22'),
            accountCodeSnapshot: '1010101001',
            accountTitleSnapshot: 'Cash On Hand',
            currencyCode: 'PHP',
            exchangeRate: new Prisma.Decimal(1),
            party: null,
            partyId: null,
            partyCodeSnapshot: 'EMP-0001',
            partyNameSnapshot: 'Employee',
            projectCode: null,
            projectName: null,
            remarks: null,
            responsibilityCenterId: null,
            responsibilityCenterCodeSnapshot: null,
            responsibilityCenterSnapshot: null,
            details: [
              {
                id: 11n,
                lineNumber: 1,
                date: new Date('2026-09-22'),
                supplierCodeSnapshot: 'SUP-001',
                supplierNameSnapshot: 'Supplier',
                grossAmount: new Prisma.Decimal(100),
                amount: new Prisma.Decimal(100),
                netAmount: new Prisma.Decimal(89.29),
                disburseAmount: new Prisma.Decimal(98.21),
                vatType: 'Input VAT',
                vatPercent: new Prisma.Decimal(12),
                vatAmount: new Prisma.Decimal(10.71),
                ewtCode: 'WC100',
                ewtPercent: new Prisma.Decimal(2),
                ewtAmount: new Prisma.Decimal(1.79),
                expenseType: 'Electricity',
                particulars: 'Electric bill',
                remarks: null,
                responsibilityCenterId: null,
                responsibilityCenterCodeSnapshot: null,
                responsibilityCenterSnapshot: null,
              },
            ],
          },
        ]),
      },
      revolvingFundReplenishmentDetail: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as unknown as PrismaService;
    const copyFromService = new RevolvingFundService(prisma, {} as CompanyCurrencyService);

    const result = await copyFromService.findCopyFromCandidates({ companyId: 7, id: 1, permissions: [], role: AppRole.SUPER_ADMIN } as never, {});

    expect(result.records[0]?.details[0]).toEqual(expect.objectContaining({ disbursementType: 'Electricity', expenseType: 'Electricity' }));
  });
});
