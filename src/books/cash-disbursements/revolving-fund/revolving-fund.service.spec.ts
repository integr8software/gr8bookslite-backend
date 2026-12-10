import { BadRequestException } from '@nestjs/common';
import { Prisma, RevolvingFundStatus } from '#gr8neo/prisma/books';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { AppRole } from '../../../common/enums/app-role.enum';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { RevolvingFundService } from './revolving-fund.service';

const fundLifecycleStub = { resolveSpendingFund: jest.fn(), assertCashAvailable: jest.fn(), syncFund: jest.fn() } as never;

type RevolvingFundServiceInternals = {
  assertStatusChangeAllowedWhenUsed: (companyId: number, recordId: bigint, transactionNo: string, targetStatus: RevolvingFundStatus) => Promise<void>;
  isSubmittedStatus: (status: RevolvingFundStatus) => boolean;
  getPostedAuditData: (status: RevolvingFundStatus, userId: number) => Record<string, unknown>;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: RevolvingFundStatus, amount?: number) => Promise<RevolvingFundStatus>;
  assertRevolvingFundReady: (record: {
    fundId?: bigint | null;
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    accountCodeSnapshot: string | null;
    accountTitleSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      partyNameSnapshot: string | null;
      grossAmount: Prisma.Decimal;
      amount: Prisma.Decimal;
    }>;
  }) => void;
};

describe('RevolvingFundService', () => {
  it('allows Return to Draft after a cancelled replenishment, but blocks an active one', async () => {
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ replenishment: { transactionNo: 'RFR-42' } });
    const statusService = new RevolvingFundService(
      { persistence: { revolvingFundReplenishmentDetail: { findFirst } } } as unknown as BooksPrismaService,
      {} as CoreLookupService,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as RevolvingFundServiceInternals;

    await expect(statusService.assertStatusChangeAllowedWhenUsed(7, 301n, 'RF-301', RevolvingFundStatus.DRAFT)).resolves.toBeUndefined();
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ replenishment: expect.objectContaining({ status: { not: 'CANCELLED' } }) }),
      }),
    );
    await expect(statusService.assertStatusChangeAllowedWhenUsed(7, 301n, 'RF-301', RevolvingFundStatus.DRAFT)).rejects.toThrow('RFR-42');
  });

  const dummyCore = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    auditUserNames: jest.fn().mockResolvedValue(new Map()),
    numberingReferences: jest.fn().mockReturnValue({}),
    findManyAuditLogs: jest.fn().mockResolvedValue([]),
    countAuditLog: jest.fn().mockResolvedValue(0),
    findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 10 }),
  } as unknown as CoreLookupService;

  const service = new RevolvingFundService({ persistence: {} } as unknown as BooksPrismaService, dummyCore, {} as CompanyCurrencyService, fundLifecycleStub, {
    signalApprovalSubmitted: jest.fn(),
  } as never) as unknown as RevolvingFundServiceInternals;

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(RevolvingFundStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(RevolvingFundStatus.APPROVED)).toBe(true);
    expect(service.isSubmittedStatus(RevolvingFundStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(RevolvingFundStatus.CANCELLED)).toBe(false);
  });

  it('records approval without marking a saved fund as posted', () => {
    expect(service.getPostedAuditData(RevolvingFundStatus.APPROVED, 12)).toEqual(expect.objectContaining({ approvedByUserId: 12 }));
    expect(service.getPostedAuditData(RevolvingFundStatus.APPROVED, 12)).not.toHaveProperty('postedAt');
  });

  it('requires party, account, positive amount, and one valid detail before submission', () => {
    // Decision 2026-11-28: a voucher is paid from one fund.
    expect(() =>
      service.assertRevolvingFundReady({
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        accountCodeSnapshot: '1010',
        accountTitleSnapshot: 'Cash',
        amount: new Prisma.Decimal('100'),
        details: [],
      }),
    ).toThrow('Select the Revolving Fund this voucher is paid from.');

    expect(() =>
      service.assertRevolvingFundReady({
        fundId: 1n,
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        accountCodeSnapshot: '1010',
        accountTitleSnapshot: 'Revolving Fund',
        amount: new Prisma.Decimal('100'),
        details: [{ partyNameSnapshot: 'Supplier', grossAmount: new Prisma.Decimal('50'), amount: new Prisma.Decimal('50') }],
      }),
    ).not.toThrow();

    expect(() =>
      service.assertRevolvingFundReady({
        fundId: 1n,
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        accountCodeSnapshot: '1010',
        accountTitleSnapshot: 'Revolving Fund',
        amount: new Prisma.Decimal('0'),
        details: [{ partyNameSnapshot: 'Supplier', grossAmount: new Prisma.Decimal('50'), amount: new Prisma.Decimal('50') }],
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
    const serviceWithWorkflow = new RevolvingFundService(
      { persistence: prismaWithWorkflow } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as RevolvingFundServiceInternals;

    const prismaWithoutWorkflow = {
      approvalRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const serviceWithoutWorkflow = new RevolvingFundService(
      { persistence: prismaWithoutWorkflow } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as RevolvingFundServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RevolvingFundStatus.FOR_APPROVAL, 100)).resolves.toBe(
      RevolvingFundStatus.FOR_APPROVAL,
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, RevolvingFundStatus.FOR_APPROVAL, 100)).resolves.toBe(
      RevolvingFundStatus.APPROVED,
    );
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, RevolvingFundStatus.DRAFT, 100)).resolves.toBe(RevolvingFundStatus.DRAFT);
  });

  it('includes the source disbursement type in replenishment Copy From details', async () => {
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
                partyCodeSnapshot: 'SUP-001',
                partyNameSnapshot: 'Supplier',
                grossAmount: new Prisma.Decimal(100),
                amount: new Prisma.Decimal(100),
                netOfVatAmount: new Prisma.Decimal(89.29),
                disburseAmount: new Prisma.Decimal(98.21),
                vatType: 'Input VAT',
                vatPercent: new Prisma.Decimal(12),
                vatAmount: new Prisma.Decimal(10.71),
                ewtCode: 'WC100',
                atcRate: new Prisma.Decimal(2),
                atcAmount: new Prisma.Decimal(1.79),
                disbursementTypeSnapshot: 'Electricity',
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
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const copyFromService = new RevolvingFundService(
      { persistence: prisma } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    );

    const result = await copyFromService.findCopyFromCandidates({ companyId: 7, id: 1, permissions: [], role: AppRole.SUPER_ADMIN } as never, {});

    expect(prisma.revolvingFund.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: RevolvingFundStatus.APPROVED }) }),
    );
    expect(result.records[0]?.details[0]).toEqual(expect.objectContaining({ disbursementType: 'Electricity' }));
  });

  it('loads approval history and audit trail for a revolving fund', async () => {
    const now = new Date('2026-10-01T08:00:00.000Z');
    const rf = {
      id: 601n,
      companyId: 7,
      transactionNo: 'RF-2026-000001',
      status: RevolvingFundStatus.FOR_APPROVAL,
      createdAt: now,
      updatedAt: now,
      postedAt: null,
      approvedAt: null,
      disapprovedAt: null,
    };
    const approvalTransaction = {
      id: 11n,
      createdAt: now,
      approvers: [
        {
          sequence: 1,
          status: 'PENDING',
          approvedAt: null,
          remarks: 'Reviewing RF',
          user: { name: 'Fund Approver' },
        },
      ],
    };
    const auditLogs = [
      {
        id: 7n,
        action: 'CREATE',
        createdAt: now,
        actorUser: { name: 'Custodian' },
        metadata: { description: 'Revolving Fund created' },
      },
    ];
    const prisma = {
      revolvingFund: {
        findFirst: jest.fn().mockResolvedValue(rf),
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
    const rfService = new RevolvingFundService(
      { persistence: prisma } as unknown as BooksPrismaService,
      coreMock,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    );

    const historyResult = await rfService.getApprovalHistory({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '601');
    expect(historyResult.history.approvers).toHaveLength(1);
    expect(historyResult.history.approvers[0].name).toBe('Fund Approver');

    const auditResult = await rfService.getAuditTrail({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '601');
    expect(auditResult.events).toHaveLength(1);
    expect(auditResult.events[0].actorName).toBe('Custodian');
  });
});
