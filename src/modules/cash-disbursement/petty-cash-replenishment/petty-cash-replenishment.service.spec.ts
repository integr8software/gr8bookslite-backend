import { BadRequestException } from '@nestjs/common';
import { PettyCashReplenishmentStatus, Prisma } from '@prisma/client';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { PettyCashReplenishmentDetailDto } from './dto/petty-cash-replenishment-detail.dto';
import { PettyCashReplenishmentService } from './petty-cash-replenishment.service';

type PettyCashReplenishmentServiceInternals = {
  isSubmittedStatus: (status: PettyCashReplenishmentStatus) => boolean;
  assertUniquePettyCashVoucherNumbers: (details?: Array<{ pettyCashNo?: string; voucherNo?: string }>) => void;
  assertPettyCashReplenishmentReady: (record: {
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    accountCodeSnapshot: string | null;
    accountTitleSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      supplierNameSnapshot: string | null;
      amount: Prisma.Decimal;
    }>;
  }) => void;
  validatePettyCashSourceDetails: (
    tx: Prisma.TransactionClient,
    input: {
      branchUnitId: number | null;
      companyId: number;
      currencyCode: string;
      currentTargetId?: bigint;
      details?: PettyCashReplenishmentDetailDto[];
    },
  ) => Promise<void>;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: PettyCashReplenishmentStatus) => Promise<PettyCashReplenishmentStatus>;
};

describe('PettyCashReplenishmentService', () => {
  const service = new PettyCashReplenishmentService({} as PrismaService, {} as CompanyCurrencyService) as unknown as PettyCashReplenishmentServiceInternals;

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(PettyCashReplenishmentStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(PettyCashReplenishmentStatus.POSTED)).toBe(true);
    expect(service.isSubmittedStatus(PettyCashReplenishmentStatus.POSTED)).toBe(true);
    expect(service.isSubmittedStatus(PettyCashReplenishmentStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(PettyCashReplenishmentStatus.CANCELLED)).toBe(false);
  });

  it('requires party, account, positive amount, and one valid detail before submission', () => {
    expect(() =>
      service.assertPettyCashReplenishmentReady({
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        accountCodeSnapshot: '1010',
        accountTitleSnapshot: 'Petty Cash',
        amount: new Prisma.Decimal('100'),
        details: [{ supplierNameSnapshot: 'Supplier', amount: new Prisma.Decimal('50') }],
      }),
    ).not.toThrow();

    expect(() =>
      service.assertPettyCashReplenishmentReady({
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        accountCodeSnapshot: '1010',
        accountTitleSnapshot: 'Petty Cash',
        amount: new Prisma.Decimal('100'),
        details: [{ supplierNameSnapshot: '', amount: new Prisma.Decimal('50') }],
      }),
    ).toThrow(BadRequestException);
  });

  it('ignores non-PCV references but requires unique Petty Cash Voucher numbers', () => {
    expect(() => service.assertUniquePettyCashVoucherNumbers([{ pettyCashNo: 'RF:RF-000001' }, { voucherNo: 'rf:RF-000001' }])).not.toThrow();

    expect(() => service.assertUniquePettyCashVoucherNumbers([{ pettyCashNo: 'PCV:PCV-000001' }, { voucherNo: 'pcv:PCV-000001' }])).toThrow(
      'Petty Cash Voucher Numbers must be unique.',
    );
  });

  it('allows copying Petty Cash Vouchers from different parties than the replenishment party', async () => {
    const mockTx = {
      pettyCashVoucher: {
        findMany: jest.fn().mockResolvedValue([
          {
            branchUnitId: 1,
            currencyCode: 'PHP',
            details: [{ amount: 100, disburseAmount: 100, grossAmount: 100 }],
            id: 101n,
            partyCodeSnapshot: 'SUP-001',
            partyId: 10n,
            status: 'POSTED',
            transactionNo: 'PCV-000001',
          },
          {
            branchUnitId: 1,
            currencyCode: 'PHP',
            details: [{ amount: 200, disburseAmount: 200, grossAmount: 200 }],
            id: 102n,
            partyCodeSnapshot: 'SUP-002',
            partyId: 20n,
            status: 'POSTED',
            transactionNo: 'PCV-000002',
          },
        ]),
      },
      pettyCashReplenishmentDetail: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $executeRaw: jest.fn().mockResolvedValue(1),
    } as unknown as Prisma.TransactionClient;

    await expect(
      service.validatePettyCashSourceDetails(mockTx, {
        branchUnitId: 1,
        companyId: 1,
        currencyCode: 'PHP',
        details: [
          { amount: 100, disburseAmount: 100, pettyCashNo: 'PCV:PCV-000001' },
          { amount: 200, disburseAmount: 200, pettyCashNo: 'PCV:PCV-000002' },
        ],
      }),
    ).resolves.toBeUndefined();
  });

  it('keeps FOR_APPROVAL status only when an active approval workflow exists', async () => {
    const prismaWithWorkflow = {
      approvalRule: {
        findFirst: jest.fn().mockResolvedValue({ id: 'rule-1' }),
      },
    } as unknown as PrismaService;
    const serviceWithWorkflow = new PettyCashReplenishmentService(
      prismaWithWorkflow,
      {} as CompanyCurrencyService,
    ) as unknown as PettyCashReplenishmentServiceInternals;

    const prismaWithoutWorkflow = {
      approvalRule: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;
    const serviceWithoutWorkflow = new PettyCashReplenishmentService(
      prismaWithoutWorkflow,
      {} as CompanyCurrencyService,
    ) as unknown as PettyCashReplenishmentServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, PettyCashReplenishmentStatus.FOR_APPROVAL)).resolves.toBe(
      PettyCashReplenishmentStatus.FOR_APPROVAL,
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, PettyCashReplenishmentStatus.FOR_APPROVAL)).resolves.toBe(
      PettyCashReplenishmentStatus.POSTED,
    );
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, PettyCashReplenishmentStatus.DRAFT)).resolves.toBe(
      PettyCashReplenishmentStatus.DRAFT,
    );
  });
});
