import { BadRequestException } from '@nestjs/common';
import { PettyCashVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { assertDraftCanBeDeleted, assertTransactionStatusChange, PettyCashVoucherService } from './petty-cash-voucher.service';
import { PettyCashVoucherDetailDto } from './dto/petty-cash-voucher-detail.dto';
import type { RequestForPaymentCopySourceService } from '../request-for-payment/copy-from/request-for-payment-copy-source.service';

const fundLifecycleStub = { resolveSpendingFund: jest.fn(), assertCashAvailable: jest.fn(), syncFund: jest.fn() } as never;

const rfpCopySourceStub = {
  validateLines: jest.fn(),
  findRequestIdsForVoucher: jest.fn().mockResolvedValue([]),
  syncForVoucher: jest.fn(),
} as unknown as RequestForPaymentCopySourceService;

type PettyCashVoucherServiceInternals = {
  createDetails: (
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number | null,
    pcvId: bigint,
    details: PettyCashVoucherDetailDto[],
  ) => Promise<void>;
  isSubmittedStatus: (status: PettyCashVoucherStatus) => boolean;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: PettyCashVoucherStatus, amount?: number) => Promise<PettyCashVoucherStatus>;
  assertPettyCashVoucherReady: (record: {
    fundId?: bigint | null;
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      partyNameSnapshot: string | null;
      grossAmount: Prisma.Decimal;
    }>;
  }) => void;
  assertStatusChangeAllowedWhenUsed: (companyId: number, recordId: bigint, transactionNo: string, targetStatus: PettyCashVoucherStatus) => Promise<void>;
};

describe('PettyCashVoucherService', () => {
  it('lets an approved voucher only be cancelled, uncancels to Draft, and keeps draft deletion separate', () => {
    const approved = { status: PettyCashVoucherStatus.APPROVED, postedAt: new Date() };
    expect(() => assertTransactionStatusChange(approved, PettyCashVoucherStatus.CANCELLED)).not.toThrow();
    expect(() => assertTransactionStatusChange(approved, PettyCashVoucherStatus.FOR_APPROVAL)).toThrow(BadRequestException);
    expect(() => assertTransactionStatusChange(approved, PettyCashVoucherStatus.DRAFT)).toThrow(BadRequestException);
    const cancelled = { status: PettyCashVoucherStatus.CANCELLED, postedAt: null };
    expect(() => assertTransactionStatusChange(cancelled, PettyCashVoucherStatus.DRAFT)).not.toThrow();
    expect(() => assertTransactionStatusChange(cancelled, PettyCashVoucherStatus.APPROVED)).toThrow(BadRequestException);
    expect(() => assertDraftCanBeDeleted(approved)).toThrow(BadRequestException);
    expect(() => assertDraftCanBeDeleted({ status: PettyCashVoucherStatus.DRAFT })).not.toThrow();
  });

  const service = new PettyCashVoucherService(
    { persistence: {} } as BooksPrismaService,
    {} as CoreLookupService,
    {} as CompanyCurrencyService,
    rfpCopySourceStub,
    fundLifecycleStub,
  ) as unknown as PettyCashVoucherServiceInternals;

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(PettyCashVoucherStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(PettyCashVoucherStatus.APPROVED)).toBe(true);
    expect(service.isSubmittedStatus(PettyCashVoucherStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(PettyCashVoucherStatus.CANCELLED)).toBe(false);
  });

  it.each([PettyCashVoucherStatus.CANCELLED, PettyCashVoucherStatus.DRAFT, PettyCashVoucherStatus.FOR_APPROVAL])(
    'allows %s when a copied replenishment is also cancelled',
    async (targetStatus) => {
      const findFirst = jest.fn().mockResolvedValue(null);
      const statusService = new PettyCashVoucherService(
        { persistence: { pettyCashReplenishmentDetail: { findFirst } } } as unknown as BooksPrismaService,
        {} as CoreLookupService,
        {} as CompanyCurrencyService,
        rfpCopySourceStub,
        fundLifecycleStub,
      ) as unknown as PettyCashVoucherServiceInternals;

      await expect(statusService.assertStatusChangeAllowedWhenUsed(7, 301n, 'PCV-301', targetStatus)).resolves.toBeUndefined();
      expect(findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            pettyCashVoucherId: 301n,
            replenishment: expect.objectContaining({ status: { not: 'CANCELLED' } }),
          }),
        }),
      );
    },
  );

  it.each([PettyCashVoucherStatus.CANCELLED, PettyCashVoucherStatus.DRAFT, PettyCashVoucherStatus.FOR_APPROVAL])(
    'blocks %s while an active replenishment uses the voucher',
    async (targetStatus) => {
      const statusService = new PettyCashVoucherService(
        {
          persistence: { pettyCashReplenishmentDetail: { findFirst: jest.fn().mockResolvedValue({ replenishment: { transactionNo: 'PCR-42' } }) } },
        } as unknown as BooksPrismaService,
        {} as CoreLookupService,
        {} as CompanyCurrencyService,
        rfpCopySourceStub,
        fundLifecycleStub,
      ) as unknown as PettyCashVoucherServiceInternals;

      await expect(statusService.assertStatusChangeAllowedWhenUsed(7, 301n, 'PCV-301', targetStatus)).rejects.toThrow('PCR-42');
    },
  );

  it('requires party, positive amount, and one valid detail before submission', () => {
    // Decision 2026-11-28: a voucher is paid from one fund.
    expect(() =>
      service.assertPettyCashVoucherReady({ partyCodeSnapshot: 'EMP-001', partyNameSnapshot: 'Employee', amount: new Prisma.Decimal('100'), details: [] }),
    ).toThrow('Select the Petty Cash Fund this voucher is paid from.');

    expect(() =>
      service.assertPettyCashVoucherReady({
        fundId: 1n,
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        amount: new Prisma.Decimal('100'),
        details: [{ partyNameSnapshot: 'Supplier', grossAmount: new Prisma.Decimal('50') }],
      }),
    ).not.toThrow();

    expect(() =>
      service.assertPettyCashVoucherReady({
        fundId: 1n,
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        amount: new Prisma.Decimal('100'),
        details: [],
      }),
    ).toThrow(BadRequestException);
  });

  it('stores the selected disbursement type ID and separate linked account snapshots', async () => {
    const create = jest.fn();
    const findFirst = jest.fn().mockResolvedValue({
      id: 17n,
      name: 'Staff Meals',
      expenseCoaId: 29n,
      expenseCoa: { accountCode: '5201', accountTitle: 'Employee Welfare Expense' },
    });
    const tx = { defaultAccount: { findFirst }, pettyCashVoucherDetail: { create } } as unknown as Prisma.TransactionClient;

    await service.createDetails(tx, 1, null, 10n, [{ disbursementTypeId: '17', grossAmount: 100, atcAmount: 2 }]);

    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 17n, companyId: 1, type: 'EXPENSE' }) }));
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        disbursementTypeId: 17n,
        disbursementTypeSnapshot: 'Staff Meals',
        disbursementAccountId: 29n,
        accountCodeSnapshot: '5201',
        accountTitleSnapshot: 'Employee Welfare Expense',
        netPayableAmount: 98,
      }),
    });
  });

  it.each(['EWT', 'CWT', 'FWT', 'WVAT'])('allows only EWT for petty cash when selecting %s', async (taxType) => {
    const create = jest.fn();
    const findMany = jest.fn().mockImplementation(async ({ where }) => (where.taxType.in.includes(taxType) ? [{ id: 42 }] : []));
    const tx = { tax: { findMany }, pettyCashVoucherDetail: { create } } as unknown as Prisma.TransactionClient;
    const result = service.createDetails(tx, 1, null, 10n, [{ grossAmount: 100, atcId: 42 }]);

    if (taxType === 'EWT') {
      await expect(result).resolves.toBeUndefined();
      expect(create).toHaveBeenCalledWith({ data: expect.objectContaining({ atcId: 42 }) });
    } else {
      await expect(result).rejects.toThrow('Line 1 EWT (ATC ID: 42, code: none) was not found or is inactive.');
      expect(create).not.toHaveBeenCalled();
    }
  });

  it('keeps FOR_APPROVAL status only when an active approval workflow exists', async () => {
    const prismaWithWorkflow = {
      persistence: {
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
      },
    } as unknown as BooksPrismaService;
    const serviceWithWorkflow = new PettyCashVoucherService(
      prismaWithWorkflow,
      {} as CoreLookupService,
      {} as CompanyCurrencyService,
      rfpCopySourceStub,
      fundLifecycleStub,
    ) as unknown as PettyCashVoucherServiceInternals;

    const prismaWithoutWorkflow = {
      persistence: {
        approvalRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
        approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
      },
    } as unknown as BooksPrismaService;
    const serviceWithoutWorkflow = new PettyCashVoucherService(
      prismaWithoutWorkflow,
      {} as CoreLookupService,
      {} as CompanyCurrencyService,
      rfpCopySourceStub,
      fundLifecycleStub,
    ) as unknown as PettyCashVoucherServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, PettyCashVoucherStatus.FOR_APPROVAL, 100)).resolves.toBe(
      PettyCashVoucherStatus.FOR_APPROVAL,
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, PettyCashVoucherStatus.FOR_APPROVAL, 100)).resolves.toBe(
      PettyCashVoucherStatus.APPROVED,
    );
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, PettyCashVoucherStatus.DRAFT, 100)).resolves.toBe(PettyCashVoucherStatus.DRAFT);
  });

  it('loads approval history and audit trail for a petty cash voucher', async () => {
    const now = new Date('2026-10-01T08:00:00.000Z');
    const pcv = {
      id: 301n,
      companyId: 7,
      transactionNo: 'PCV-2026-000001',
      status: PettyCashVoucherStatus.FOR_APPROVAL,
      createdAt: now,
      updatedAt: now,
      postedAt: null,
      approvedAt: null,
      disapprovedAt: null,
    };
    const approvalTransaction = {
      id: 7n,
      createdAt: now,
      approvers: [
        {
          sequence: 1,
          status: 'PENDING',
          approvedAt: null,
          remarks: 'Pending approval',
          user: { name: 'PCV Approver' },
        },
      ],
    };
    const auditLogs = [
      {
        id: 3n,
        action: 'CREATE',
        createdAt: now,
        actorUser: { name: 'Custodian' },
        metadata: { description: 'PCV created' },
      },
    ];
    const prisma = {
      persistence: {
        pettyCashVoucher: {
          findFirst: jest.fn().mockResolvedValue(pcv),
        },
        approvalTransaction: {
          findFirst: jest.fn().mockResolvedValue(approvalTransaction),
        },
      },
    } as unknown as BooksPrismaService;
    const core = {
      assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
      findManyAuditLogs: jest.fn().mockResolvedValue(auditLogs),
      countAuditLog: jest.fn().mockResolvedValue(1),
    } as unknown as CoreLookupService;
    const pcvService = new PettyCashVoucherService(prisma, core, {} as CompanyCurrencyService, rfpCopySourceStub, fundLifecycleStub);

    const historyResult = await pcvService.getApprovalHistory({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '301');
    expect(historyResult.history.approvers).toHaveLength(1);
    expect(historyResult.history.approvers[0].name).toBe('PCV Approver');

    const auditResult = await pcvService.getAuditTrail({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '301');
    expect(auditResult.events).toHaveLength(1);
    expect(auditResult.events[0].actorName).toBe('Custodian');
  });
});
