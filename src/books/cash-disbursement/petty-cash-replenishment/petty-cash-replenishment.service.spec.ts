import { BadRequestException } from '@nestjs/common';
import { PettyCashReplenishmentStatus, Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { PettyCashReplenishmentDetailDto } from './dto/petty-cash-replenishment-detail.dto';
import { assertDraftCanBeDeleted, assertTransactionStatusChange, PettyCashReplenishmentService } from './petty-cash-replenishment.service';

const fundLifecycleStub = { resolveSpendingFund: jest.fn(), assertCashAvailable: jest.fn(), syncFund: jest.fn() } as never;

type PettyCashReplenishmentServiceInternals = {
  isSubmittedStatus: (status: PettyCashReplenishmentStatus) => boolean;
  assertUniquePettyCashVoucherNumbers: (details?: Array<{ pettyCashNo?: string; voucherNo?: string }>) => void;
  createDetails: (
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number | null,
    replenishmentId: bigint,
    details: PettyCashReplenishmentDetailDto[],
  ) => Promise<void>;
  assertPettyCashReplenishmentReady: (record: {
    fundId?: bigint | null;
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      supplierNameSnapshot: string | null;
      grossAmount: Prisma.Decimal;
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
      fundId: bigint | null;
    },
  ) => Promise<void>;
  resolveApprovalAwareSubmissionStatus: (
    companyId: number,
    requestedStatus: PettyCashReplenishmentStatus,
    amount?: number,
  ) => Promise<PettyCashReplenishmentStatus>;
  assertStatusChangeAllowedWhenUsed: (companyId: number, recordId: bigint, transactionNo: string, targetStatus: PettyCashReplenishmentStatus) => Promise<void>;
};

describe('PettyCashReplenishmentService', () => {
  it('lets an approved replenishment only be cancelled, uncancels to Draft, and keeps draft deletion separate', () => {
    const approved = { status: PettyCashReplenishmentStatus.APPROVED, postedAt: new Date() };
    expect(() => assertTransactionStatusChange(approved, PettyCashReplenishmentStatus.CANCELLED)).not.toThrow();
    expect(() => assertTransactionStatusChange(approved, PettyCashReplenishmentStatus.FOR_APPROVAL)).toThrow(BadRequestException);
    expect(() => assertTransactionStatusChange(approved, PettyCashReplenishmentStatus.DRAFT)).toThrow(BadRequestException);
    const cancelled = { status: PettyCashReplenishmentStatus.CANCELLED, postedAt: null };
    expect(() => assertTransactionStatusChange(cancelled, PettyCashReplenishmentStatus.DRAFT)).not.toThrow();
    expect(() => assertTransactionStatusChange(cancelled, PettyCashReplenishmentStatus.APPROVED)).toThrow(BadRequestException);
    expect(() => assertDraftCanBeDeleted(approved)).toThrow(BadRequestException);
    expect(() => assertDraftCanBeDeleted({ status: PettyCashReplenishmentStatus.DRAFT })).not.toThrow();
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
      id: 91n,
      name: 'Fuel Expense',
      expenseCoaId: 92n,
      expenseCoa: { accountCode: '5201', accountTitle: 'Vehicle Fuel' },
    });
    const tx = { defaultAccount: { findFirst }, pettyCashReplenishmentDetail: { create } };
    const writeService = new PettyCashReplenishmentService(
      { persistence: {} } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as {
      createDetails: (tx: unknown, companyId: number, branchUnitId: number | null, id: bigint, details: unknown[]) => Promise<void>;
    };

    await writeService.createDetails(tx, 7, null, 11n, [{ disbursementTypeId: '91', grossAmount: 100 }]);

    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 91n, companyId: 7, type: 'EXPENSE', deletedAt: null } }));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          disbursementTypeId: 91n,
          disbursementTypeSnapshot: 'Fuel Expense',
          disbursementAccountId: 92n,
          accountCodeSnapshot: '5201',
          accountTitleSnapshot: 'Vehicle Fuel',
        }),
      }),
    );
  });
  const service = new PettyCashReplenishmentService(
    { persistence: {} } as unknown as BooksPrismaService,
    dummyCore,
    {} as CompanyCurrencyService,
    fundLifecycleStub,
    { signalApprovalSubmitted: jest.fn() } as never,
  ) as unknown as PettyCashReplenishmentServiceInternals;

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(PettyCashReplenishmentStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(PettyCashReplenishmentStatus.APPROVED)).toBe(true);
    expect(service.isSubmittedStatus(PettyCashReplenishmentStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(PettyCashReplenishmentStatus.CANCELLED)).toBe(false);
  });

  it.each([PettyCashReplenishmentStatus.CANCELLED, PettyCashReplenishmentStatus.DRAFT, PettyCashReplenishmentStatus.FOR_APPROVAL])(
    'blocks %s after an active Cash Voucher has copied the replenishment',
    async (targetStatus) => {
      const cashFindFirst = jest.fn().mockResolvedValue({ voucher: { transactionNo: 'CV-9' } });
      const statusService = new PettyCashReplenishmentService(
        {
          persistence: {
            cashVoucherDetail: { findFirst: cashFindFirst },
            disbursementVoucherDetail: { findFirst: jest.fn().mockResolvedValue(null) },
          },
        } as unknown as BooksPrismaService,
        dummyCore,
        {} as CompanyCurrencyService,
        fundLifecycleStub,
        { signalApprovalSubmitted: jest.fn() } as never,
      ) as unknown as PettyCashReplenishmentServiceInternals;

      await expect(statusService.assertStatusChangeAllowedWhenUsed(7, 88n, 'PCR-88', targetStatus)).rejects.toThrow('CV-9');
      expect(cashFindFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ voucher: expect.objectContaining({ status: { not: 'CANCELLED' } }) }),
        }),
      );
    },
  );

  it('allows return to Draft when copied Cash and Disbursement Vouchers are cancelled', async () => {
    const cashFindFirst = jest.fn().mockResolvedValue(null);
    const disbursementFindFirst = jest.fn().mockResolvedValue(null);
    const statusService = new PettyCashReplenishmentService(
      {
        persistence: {
          cashVoucherDetail: { findFirst: cashFindFirst },
          disbursementVoucherDetail: { findFirst: disbursementFindFirst },
        },
      } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as PettyCashReplenishmentServiceInternals;

    await expect(statusService.assertStatusChangeAllowedWhenUsed(7, 88n, 'PCR-88', PettyCashReplenishmentStatus.DRAFT)).resolves.toBeUndefined();
    expect(cashFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ voucher: expect.objectContaining({ status: { not: 'CANCELLED' } }) }) }),
    );
    expect(disbursementFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ voucher: expect.objectContaining({ status: { not: 'CANCELLED' } }) }) }),
    );
  });

  it('blocks cancellation after a Disbursement Voucher has copied the replenishment', async () => {
    const statusService = new PettyCashReplenishmentService(
      {
        persistence: {
          cashVoucherDetail: { findFirst: jest.fn().mockResolvedValue(null) },
          disbursementVoucherDetail: { findFirst: jest.fn().mockResolvedValue({ voucher: { transactionNo: 'DV-12' } }) },
        },
      } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as PettyCashReplenishmentServiceInternals;

    await expect(statusService.assertStatusChangeAllowedWhenUsed(7, 88n, 'PCR-88', PettyCashReplenishmentStatus.CANCELLED)).rejects.toThrow('DV-12');
  });

  it('allows cancellation when the replenishment has never been copied into CV or DV', async () => {
    const statusService = new PettyCashReplenishmentService(
      {
        persistence: {
          cashVoucherDetail: { findFirst: jest.fn().mockResolvedValue(null) },
          disbursementVoucherDetail: { findFirst: jest.fn().mockResolvedValue(null) },
        },
      } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as PettyCashReplenishmentServiceInternals;

    await expect(statusService.assertStatusChangeAllowedWhenUsed(7, 88n, 'PCR-88', PettyCashReplenishmentStatus.CANCELLED)).resolves.toBeUndefined();
  });

  it('requires party, positive amount, and one valid detail before submission', () => {
    // Decision 2026-11-28: a replenishment restores one fund.
    expect(() =>
      service.assertPettyCashReplenishmentReady({
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        amount: new Prisma.Decimal('100'),
        details: [],
      }),
    ).toThrow('Select the Petty Cash Fund this replenishment restores.');

    expect(() =>
      service.assertPettyCashReplenishmentReady({
        fundId: 1n,
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        amount: new Prisma.Decimal('100'),
        details: [{ supplierNameSnapshot: 'Supplier', grossAmount: new Prisma.Decimal('50') }],
      }),
    ).not.toThrow();

    expect(() =>
      service.assertPettyCashReplenishmentReady({
        fundId: 1n,
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        amount: new Prisma.Decimal('100'),
        details: [{ supplierNameSnapshot: '', grossAmount: new Prisma.Decimal('50') }],
      }),
    ).toThrow(BadRequestException);
  });

  it('allows repeated PCV references across replenishment detail lines', () => {
    expect(() => service.assertUniquePettyCashVoucherNumbers([{ pettyCashNo: 'RF:RF-000001' }, { voucherNo: 'rf:RF-000001' }])).not.toThrow();

    expect(() => service.assertUniquePettyCashVoucherNumbers([{ pettyCashNo: 'PCV:PCV-000001' }, { voucherNo: 'pcv:PCV-000001' }])).not.toThrow();
  });

  it('stores separate custodian and supplier Party IDs with snapshots from those IDs', async () => {
    const create = jest.fn().mockResolvedValue({ id: 1n });
    const tx = {
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 1n, transactionNo: 'PCV-1', partyId: 10n, partyCodeSnapshot: 'OLD-C', partyNameSnapshot: 'Old Custodian' }]),
      },
      party: {
        findFirst: jest
          .fn()
          .mockImplementation(({ where }) =>
            Promise.resolve(
              where.id === 10n
                ? { id: 10n, partyCodeNo: 'C-NEW', partyName: 'Current Custodian' }
                : { id: 20n, partyCodeNo: 'S-NEW', partyName: 'Current Supplier' },
            ),
          ),
      },
      pettyCashReplenishmentDetail: { create },
    } as unknown as Prisma.TransactionClient;

    await service.createDetails(tx, 1, null, 2n, [
      {
        pettyCashNo: 'PCV:PCV-1',
        supplierPartyId: '20',
        custodianPartyId: '10',
        grossAmount: 100,
        atcAmount: 2,
        netPayableAmount: 98,
        particulars: 'Supplies',
      },
    ]);

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          custodianPartyId: 10n,
          custodianCodeSnapshot: 'C-NEW',
          supplierPartyId: 20n,
          supplierCodeSnapshot: 'S-NEW',
          netPayableAmount: 98,
          particulars: 'Supplies',
        }),
      }),
    );
    expect(create.mock.calls[0][0].data).not.toHaveProperty('remarks');
  });

  it('stores selected VAT and withholding tax IDs from the allowed tax types', async () => {
    const create = jest.fn().mockResolvedValue({ id: 1n });
    const findMany = jest.fn().mockImplementation(({ where }) => Promise.resolve([{ id: where.id }]));
    const tx = {
      tax: { findMany },
      pettyCashReplenishmentDetail: { create },
    } as unknown as Prisma.TransactionClient;

    await service.createDetails(tx, 1, null, 2n, [{ grossAmount: 100, vatTypeId: 11, atcId: 22 }]);

    expect(findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ id: 11, taxType: { in: ['INPUT VAT'] } }),
      }),
    );
    expect(findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({ id: 22, taxType: { in: ['EWT'] } }),
      }),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ vatTypeId: 11, atcId: 22 }),
      }),
    );
  });

  it('allows copying Petty Cash Vouchers from different parties than the replenishment party', async () => {
    const mockTx = {
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([
          {
            branchUnitId: 1,
            currencyCode: 'PHP',
            details: [{ amount: 100, disburseAmount: 100, grossAmount: 100 }],
            id: 101n,
            partyCodeSnapshot: 'SUP-001',
            partyId: 10n,
            status: 'APPROVED',
            fundId: 5n,
            releasedAt: new Date('2026-11-27T02:00:00Z'),
            transactionNo: 'PCV-000001',
          },
          {
            branchUnitId: 1,
            currencyCode: 'PHP',
            details: [{ amount: 200, disburseAmount: 200, grossAmount: 200 }],
            id: 102n,
            partyCodeSnapshot: 'SUP-002',
            partyId: 20n,
            status: 'APPROVED',
            fundId: 5n,
            releasedAt: new Date('2026-11-27T03:00:00Z'),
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
        fundId: 5n,
        details: [
          { grossAmount: 100, netPayableAmount: 100, pettyCashNo: 'PCV:PCV-000001' },
          { grossAmount: 200, netPayableAmount: 200, pettyCashNo: 'PCV:PCV-000002' },
        ],
      }),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['is paid from another fund', { fundId: 6n }, 'is paid from another fund'],
    ['has unreleased cash', { releasedAt: null }, 'cash is not released yet'],
  ])('rejects a Petty Cash Voucher that %s', async (_label, override, message) => {
    const mockTx = {
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
      pettyCashVoucher: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([
          {
            branchUnitId: 1,
            currencyCode: 'PHP',
            details: [{ netPayableAmount: 100, grossAmount: 100 }],
            id: 101n,
            partyCodeSnapshot: 'SUP-001',
            partyId: 10n,
            status: 'APPROVED',
            fundId: 5n,
            releasedAt: new Date('2026-11-27T02:00:00Z'),
            transactionNo: 'PCV-000001',
            ...override,
          },
        ]),
      },
      pettyCashReplenishmentDetail: { findMany: jest.fn().mockResolvedValue([]) },
      $executeRaw: jest.fn().mockResolvedValue(1),
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.validatePettyCashSourceDetails(mockTx, {
        branchUnitId: 1,
        companyId: 1,
        currencyCode: 'PHP',
        fundId: 5n,
        details: [{ grossAmount: 100, netPayableAmount: 100, pettyCashNo: 'PCV:PCV-000001' }],
      }),
    ).rejects.toThrow(message);
  });

  describe('source checks on the bare voucher number the screen sends', () => {
    const sourcePcv = {
      branchUnitId: 1,
      currencyCode: 'PHP',
      details: [{ netPayableAmount: 1000, grossAmount: 1000 }],
      id: 101n,
      partyCodeSnapshot: 'SUP-001',
      partyId: 10n,
      status: 'APPROVED',
      fundId: 5n,
      releasedAt: new Date('2026-11-27T02:00:00Z'),
      transactionNo: 'PCV-000001',
    };
    function sourceTx(override: object, consumed: Array<{ grossAmount: number; netPayableAmount: number }> = []) {
      return {
        journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
        pettyCashVoucher: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findMany: jest.fn().mockResolvedValue([{ ...sourcePcv, ...override }]),
        },
        pettyCashReplenishmentDetail: {
          findMany: jest.fn().mockResolvedValue(consumed.map((line) => ({ ...line, pettyCashVoucherId: 101n }))),
        },
      } as unknown as Prisma.TransactionClient & { pettyCashReplenishmentDetail: { findMany: jest.Mock }; pettyCashVoucher: { updateMany: jest.Mock } };
    }
    const validate = (tx: Prisma.TransactionClient, netPayableAmount = 400) =>
      service.validatePettyCashSourceDetails(tx, {
        branchUnitId: 1,
        companyId: 1,
        currencyCode: 'PHP',
        fundId: 5n,
        details: [{ grossAmount: netPayableAmount, netPayableAmount, pettyCashNo: 'PCV-000001' }],
      });

    it('validates a line without the PCV: prefix (unreleased cash is rejected)', async () => {
      await expect(validate(sourceTx({ releasedAt: null }))).rejects.toThrow('cash is not released yet');
    });

    it('locks the source voucher row before reading its remaining amount', async () => {
      const tx = sourceTx({});
      await validate(tx);
      expect(tx.pettyCashVoucher.updateMany).toHaveBeenCalledWith({ where: { id: { in: [101n] } }, data: { updatedAt: expect.any(Date) } });
    });

    it('counts a Closed replenishment as consuming the voucher, so the paid part cannot be replenished again', async () => {
      const tx = sourceTx({}, [{ grossAmount: 700, netPayableAmount: 700 }]);
      await expect(validate(tx, 400)).rejects.toThrow('only has 300.00');
      expect(tx.pettyCashReplenishmentDetail.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ replenishment: expect.objectContaining({ status: { in: expect.arrayContaining(['CLOSED']) } }) }),
        }),
      );
    });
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
    const serviceWithWorkflow = new PettyCashReplenishmentService(
      { persistence: prismaWithWorkflow } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as PettyCashReplenishmentServiceInternals;

    const prismaWithoutWorkflow = {
      approvalRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const serviceWithoutWorkflow = new PettyCashReplenishmentService(
      { persistence: prismaWithoutWorkflow } as unknown as BooksPrismaService,
      dummyCore,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    ) as unknown as PettyCashReplenishmentServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, PettyCashReplenishmentStatus.FOR_APPROVAL, 100)).resolves.toBe(
      PettyCashReplenishmentStatus.FOR_APPROVAL,
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, PettyCashReplenishmentStatus.FOR_APPROVAL, 100)).resolves.toBe(
      PettyCashReplenishmentStatus.APPROVED,
    );
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, PettyCashReplenishmentStatus.DRAFT, 100)).resolves.toBe(
      PettyCashReplenishmentStatus.DRAFT,
    );
  });

  it('loads approval history and audit trail for a petty cash replenishment', async () => {
    const now = new Date('2026-10-01T08:00:00.000Z');
    const pcr = {
      id: 501n,
      companyId: 7,
      transactionNo: 'PCR-2026-000001',
      status: PettyCashReplenishmentStatus.FOR_APPROVAL,
      createdAt: now,
      updatedAt: now,
      postedAt: null,
      approvedAt: null,
      disapprovedAt: null,
    };
    const approvalTransaction = {
      id: 10n,
      createdAt: now,
      approvers: [
        {
          sequence: 1,
          status: 'PENDING',
          approvedAt: null,
          remarks: 'Awaiting PCR review',
          user: { name: 'PCR Approver' },
        },
      ],
    };
    const auditLogs = [
      {
        id: 6n,
        action: 'CREATE',
        createdAt: now,
        actorUser: { name: 'Custodian' },
        metadata: { description: 'PCR created' },
      },
    ];
    const prisma = {
      pettyCashReplenishment: {
        findFirst: jest.fn().mockResolvedValue(pcr),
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
    const pcrService = new PettyCashReplenishmentService(
      { persistence: prisma } as unknown as BooksPrismaService,
      coreMock,
      {} as CompanyCurrencyService,
      fundLifecycleStub,
      { signalApprovalSubmitted: jest.fn() } as never,
    );

    const historyResult = await pcrService.getApprovalHistory({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '501');
    expect(historyResult.history.approvers).toHaveLength(1);
    expect(historyResult.history.approvers[0].name).toBe('PCR Approver');

    const auditResult = await pcrService.getAuditTrail({ id: 1, companyId: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '501');
    expect(auditResult.events).toHaveLength(1);
    expect(auditResult.events[0].actorName).toBe('Custodian');
  });
});
