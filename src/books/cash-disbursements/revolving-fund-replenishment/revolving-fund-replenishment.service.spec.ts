import { BadRequestException } from '@nestjs/common';
import { Prisma, RevolvingFundReplenishmentStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { RevolvingFundReplenishmentService } from './revolving-fund-replenishment.service';

const fundLifecycleStub = { resolveSpendingFund: jest.fn(), assertCashAvailable: jest.fn(), syncFund: jest.fn() } as never;

type RevolvingFundReplenishmentServiceInternals = {
  assertStatusChangeAllowedWhenUsed: (
    companyId: number,
    recordId: bigint,
    transactionNo: string,
    targetStatus: RevolvingFundReplenishmentStatus,
  ) => Promise<void>;
  buildListWhere: (companyId: number, branchUnitId: number | null, query: { sourceRfId?: string }) => Prisma.RevolvingFundReplenishmentWhereInput;
  isSubmittedStatus: (status: RevolvingFundReplenishmentStatus) => boolean;
  resolveApprovalAwareSubmissionStatus: (
    companyId: number,
    requestedStatus: RevolvingFundReplenishmentStatus,
    amount?: number,
  ) => Promise<RevolvingFundReplenishmentStatus>;
  assertRevolvingFundReplenishmentReady: (record: {
    fundId?: bigint | null;
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      supplierNameSnapshot: string | null;
      grossAmount: Prisma.Decimal;
    }>;
  }) => void;
};

describe('RevolvingFundReplenishmentService', () => {
  it('allows Return to Draft after cancelled vouchers, but blocks an active copy', async () => {
    const cashFindFirst = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ voucher: { transactionNo: 'CV-42' } });
    const disbursementFindFirst = jest.fn().mockResolvedValue(null);
    const statusService = new RevolvingFundReplenishmentService(
      {
        persistence: { cashVoucherDetail: { findFirst: cashFindFirst }, disbursementVoucherDetail: { findFirst: disbursementFindFirst } },
      } as unknown as BooksPrismaService,
      {} as CoreLookupService,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as RevolvingFundReplenishmentServiceInternals;

    await expect(statusService.assertStatusChangeAllowedWhenUsed(7, 88n, 'RFR-88', RevolvingFundReplenishmentStatus.DRAFT)).resolves.toBeUndefined();
    expect(cashFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ voucher: expect.objectContaining({ status: { not: 'CANCELLED' } }) }),
      }),
    );
    expect(disbursementFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ voucher: expect.objectContaining({ status: { not: 'CANCELLED' } }) }),
      }),
    );
    await expect(statusService.assertStatusChangeAllowedWhenUsed(7, 88n, 'RFR-88', RevolvingFundReplenishmentStatus.DRAFT)).rejects.toThrow('CV-42');
  });

  const dummyCore = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    auditUserNames: jest.fn().mockResolvedValue(new Map()),
    numberingReferences: jest.fn().mockReturnValue({}),
    findManyAuditLogs: jest.fn().mockResolvedValue([]),
    countAuditLog: jest.fn().mockResolvedValue(0),
    findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 10 }),
  } as unknown as CoreLookupService;

  it('stores the selected disbursement type ID and its separate account snapshots', async () => {
    const create = jest.fn().mockResolvedValue({ id: 1n });
    const findFirst = jest.fn().mockResolvedValue({
      id: 93n,
      name: 'Office Supplies Expense',
      expenseCoaId: 94n,
      expenseCoa: { accountCode: '5202', accountTitle: 'Office Supplies' },
    });
    const tx = { defaultAccount: { findFirst }, revolvingFundReplenishmentDetail: { create } };
    const writeService = new RevolvingFundReplenishmentService(
      { persistence: {} } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as {
      createDetails: (tx: unknown, companyId: number, branchUnitId: number | null, id: bigint, details: unknown[]) => Promise<void>;
    };

    await writeService.createDetails(tx, 7, null, 11n, [{ disbursementTypeId: '93', grossAmount: 100 }]);

    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 93n, companyId: 7, type: 'EXPENSE', deletedAt: null } }));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          disbursementTypeId: 93n,
          disbursementTypeSnapshot: 'Office Supplies Expense',
          disbursementAccountId: 94n,
          accountCodeSnapshot: '5202',
          accountTitleSnapshot: 'Office Supplies',
        }),
      }),
    );
  });

  const service = new RevolvingFundReplenishmentService(
    { persistence: {} } as unknown as BooksPrismaService,
    dummyCore,
    {} as CompanyCurrencyService,
    fundLifecycleStub,
    { signalApprovalSubmitted: jest.fn() } as never,
  ) as unknown as RevolvingFundReplenishmentServiceInternals;

  it('finds replenishments by their revolving fund source ID', () => {
    expect(service.buildListWhere(7, 3, { sourceRfId: '42' })).toEqual(
      expect.objectContaining({
        companyId: 7,
        branchUnitId: 3,
        details: { some: { revolvingFundId: 42n } },
      }),
    );
  });

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(RevolvingFundReplenishmentStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(RevolvingFundReplenishmentStatus.APPROVED)).toBe(true);
    expect(service.isSubmittedStatus(RevolvingFundReplenishmentStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(RevolvingFundReplenishmentStatus.CANCELLED)).toBe(false);
  });

  it('stores selected input VAT and EWT tax IDs', async () => {
    const create = jest.fn().mockResolvedValue({ id: 1n });
    const findMany = jest.fn().mockImplementation(({ where }) => Promise.resolve([{ id: where.id }]));
    const tx = { tax: { findMany }, revolvingFundReplenishmentDetail: { create } } as unknown as Prisma.TransactionClient;
    const writeService = service as unknown as {
      createDetails: (tx: Prisma.TransactionClient, companyId: number, branchUnitId: number | null, id: bigint, details: unknown[]) => Promise<void>;
    };

    await writeService.createDetails(tx, 7, null, 11n, [{ grossAmount: 100, vatTypeId: 11, atcId: 22 }]);

    expect(findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: expect.objectContaining({ id: 11, taxType: { in: ['INPUT VAT'] } }) }));
    expect(findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: expect.objectContaining({ id: 22, taxType: { in: ['EWT', 'CWT', 'FWT', 'WVAT'] } }) }),
    );
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ grossAmount: 100, vatTypeId: 11, atcId: 22 }) }));
  });

  it('requires party, positive amount, and one valid detail before submission', () => {
    expect(() =>
      service.assertRevolvingFundReplenishmentReady({
        fundId: 1n,
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        amount: new Prisma.Decimal('100'),
        details: [{ supplierNameSnapshot: 'Supplier', grossAmount: new Prisma.Decimal('50') }],
      }),
    ).not.toThrow();

    expect(() =>
      service.assertRevolvingFundReplenishmentReady({
        fundId: 1n,
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        amount: new Prisma.Decimal('100'),
        details: [{ supplierNameSnapshot: '', grossAmount: new Prisma.Decimal('50') }],
      }),
    ).toThrow(BadRequestException);
  });

  it('keeps FOR_APPROVAL status only when an active approval workflow exists', async () => {
    const prismaWithWorkflow = {
      approvalRule: {
        findMany: jest.fn().mockResolvedValue([
          {
            ruleType: 'default',
            routeName: 'Default',
            amount: '',
            amountRule: 'greaterThan',
            approverSetup: { type: 'Approver-based', approvers: [{ userId: 1, sequence: 1 }] },
          },
        ]),
      },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const serviceWithWorkflow = new RevolvingFundReplenishmentService(
      { persistence: prismaWithWorkflow } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as RevolvingFundReplenishmentServiceInternals;

    const prismaWithoutWorkflow = {
      approvalRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const serviceWithoutWorkflow = new RevolvingFundReplenishmentService(
      { persistence: prismaWithoutWorkflow } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as RevolvingFundReplenishmentServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RevolvingFundReplenishmentStatus.FOR_APPROVAL, 100)).resolves.toBe(
      RevolvingFundReplenishmentStatus.FOR_APPROVAL,
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, RevolvingFundReplenishmentStatus.FOR_APPROVAL, 100)).resolves.toBe(
      RevolvingFundReplenishmentStatus.APPROVED,
    );
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RevolvingFundReplenishmentStatus.DRAFT, 100)).resolves.toBe(
      RevolvingFundReplenishmentStatus.DRAFT,
    );
  });

  it('loads approval history and audit trail for a revolving fund replenishment', async () => {
    const now = new Date('2026-10-01T08:00:00.000Z');
    const rfr = {
      id: 701n,
      companyId: 7,
      transactionNo: 'RFR-2026-000001',
      status: RevolvingFundReplenishmentStatus.FOR_APPROVAL,
      createdAt: now,
      updatedAt: now,
      postedAt: null,
      approvedAt: null,
      disapprovedAt: null,
    };
    const approvalTransaction = {
      id: 12n,
      createdAt: now,
      approvers: [
        {
          sequence: 1,
          status: 'PENDING',
          approvedAt: null,
          remarks: 'Reviewing RFR',
          user: { name: 'RFR Approver' },
        },
      ],
    };
    const auditLogs = [
      {
        id: 8n,
        action: 'CREATE',
        createdAt: now,
        actorUser: { name: 'Custodian' },
        metadata: { description: 'RFR created' },
      },
    ];
    const prisma = {
      revolvingFundReplenishment: {
        findFirst: jest.fn().mockResolvedValue(rfr),
      },
      approvalTransaction: {
        findFirst: jest.fn().mockResolvedValue(approvalTransaction),
      },
    };
    const coreMock = {
      ...dummyCore,
      findManyAuditLogs: jest.fn().mockResolvedValue(auditLogs),
      countAuditLog: jest.fn().mockResolvedValue(1),
    } as unknown as CoreLookupService;
    const rfrService = new RevolvingFundReplenishmentService(
      { persistence: prisma } as unknown as BooksPrismaService,
      coreMock,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    );

    const historyResult = await rfrService.getApprovalHistory({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '701');
    expect(historyResult.history.approvers).toHaveLength(1);
    expect(historyResult.history.approvers[0].name).toBe('RFR Approver');

    const auditResult = await rfrService.getAuditTrail({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '701');
    expect(auditResult.events).toHaveLength(1);
    expect(auditResult.events[0].actorName).toBe('Custodian');
  });
});
