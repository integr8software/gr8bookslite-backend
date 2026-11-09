import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { BadRequestException } from '@nestjs/common';
import { JournalVoucherStatus, Prisma } from '#gr8neo/prisma/books';
import { CashAdvanceSettlementService } from '../../cash-disbursement/cash-advance/cash-advance-settlement.service';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';

import { JournalVoucherService } from './journal-voucher.service';
import { GetJournalVoucherListQueryDto } from './dto/get-journal-voucher-list-query.dto';
import { JournalVoucherAccountingService } from './services/journal-voucher-accounting.service';
import { AppRole } from '../../../common/enums/app-role.enum';
import * as numbering from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

type JournalVoucherServiceInternals = {
  buildListWhere: (companyId: number, branchUnitId: number, query: GetJournalVoucherListQueryDto) => Promise<Prisma.JournalVoucherWhereInput>;
  ensureStatusTransitionAllowed: (currentStatus: JournalVoucherStatus, targetStatus: JournalVoucherStatus) => void;
  getJournalEntryStatus: (status: JournalVoucherStatus) => string;
  resolveSourceVoucherLink: (
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    details: Array<{ source: string; voucherNo: string; debit?: number }>,
    excludedVoucherId?: bigint,
  ) => Promise<{ cvId: bigint | null; dvId: bigint | null }>;
  resolveNextJournalEntryNo: (tx: Prisma.TransactionClient, companyId: number) => Promise<bigint>;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: JournalVoucherStatus) => Promise<JournalVoucherStatus>;
};

describe('JournalVoucherService', () => {
  const sourceBalance = jest.fn().mockResolvedValue(new Prisma.Decimal(10000));
  const settlementService = { getLiquidationSourceBalance: sourceBalance } as unknown as CashAdvanceSettlementService;

  it('identifies the Cash Advance and remaining balance for each posted release the user can view', async () => {
    const prisma = {
      journalVoucher: { findMany: jest.fn().mockResolvedValue([]) },
      cashVoucher: { findMany: jest.fn().mockResolvedValue([{ id: 8n, transactionNo: 'CV000008' }]) },
      disbursementVoucher: { findMany: jest.fn().mockResolvedValue([{ id: 8n, transactionNo: 'DV000008' }]) },
    };
    const getLiquidationSourceAvailability = jest
      .fn()
      .mockResolvedValueOnce({ cashAdvanceNo: 'CA000004', availableAmount: new Prisma.Decimal('2500.25') })
      .mockResolvedValueOnce({ cashAdvanceNo: 'CA000005', availableAmount: new Prisma.Decimal('500.00') });
    const usageService = new JournalVoucherService(
      { persistence: prisma } as never,
      { assertCompanyAccess: jest.fn(), findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 2 }) } as never,
      {} as CompanyCurrencyService,
      {} as JournalVoucherAccountingService,
      { getLiquidationSourceAvailability } as unknown as CashAdvanceSettlementService,
    );

    const usages = await usageService.findPaymentVoucherUsage({ id: 1, companyId: 17, role: AppRole.USER, permissions: ['JV:view', 'CV:view'] } as never, 2);

    const where = { companyId: 17, branchUnitId: 2, referenceModule: 'Employee Advance', deletedAt: null, status: 'POSTED' };
    expect(prisma.cashVoucher.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(prisma.disbursementVoucher.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(getLiquidationSourceAvailability).toHaveBeenCalledWith(prisma, 17, 'CV', 8n);
    expect(getLiquidationSourceAvailability).toHaveBeenCalledWith(prisma, 17, 'DV', 8n);
    expect(usages).toMatchObject([
      { id: 'source:CV:8', cashAdvanceNo: 'CA000004', availableAmount: 2500.25, sources: [{ source: 'CV', voucherNo: 'CV000008' }] },
      { id: 'source:DV:8', cashAdvanceNo: undefined, availableAmount: 500, sources: [{ source: 'DV', voucherNo: 'DV000008' }] },
    ]);
  });

  it.each([false, true])('loads record-specific audit history with includeAll = %s', async (includeAll) => {
    const voucher = { id: 5n, companyId: 17, transactionNo: 'JV000005', status: JournalVoucherStatus.POSTED };
    const findFirst = jest.fn().mockResolvedValue(voucher);
    const core = {
      assertCompanyAccess: jest.fn(),
      findManyAuditLogs: jest.fn().mockResolvedValue([
        {
          id: 7n,
          action: 'CREATE',
          actorUser: { name: 'Ana' },
          createdAt: new Date('2026-11-04T01:00:00Z'),
          metadata: { description: 'Voucher created.' },
        },
      ]),
      countAuditLog: jest.fn().mockResolvedValue(12),
    };
    const auditService = new JournalVoucherService(
      { persistence: { journalVoucher: { findFirst } } } as never,
      core as never,
      {} as CompanyCurrencyService,
      {} as JournalVoucherAccountingService,
      settlementService,
    );
    const result = await auditService.getAuditTrail({ id: 1, companyId: 17, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '5', includeAll);
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ companyId: 17, id: 5n }) }));
    expect(core.findManyAuditLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: 17, entityType: 'JournalVoucher', entityId: '5' },
        ...(includeAll ? {} : { take: 6 }),
      }),
    );
    if (includeAll) expect(core.findManyAuditLogs.mock.calls[0][0]).not.toHaveProperty('take');
    expect(result).toMatchObject({ total: 12, events: [{ actorName: 'Ana', action: 'CREATE', description: 'Voucher created.' }] });
  });

  it.each(['edit', 'view'])('records opening a journal voucher in %s mode', async (mode) => {
    const core = { assertCompanyAccess: jest.fn(), createAuditLog: jest.fn() };
    const auditService = new JournalVoucherService(
      {
        persistence: { journalVoucher: { findFirst: jest.fn().mockResolvedValue({ id: 5n, transactionNo: 'JV000005', status: JournalVoucherStatus.POSTED }) } },
      } as never,
      core as never,
      {} as CompanyCurrencyService,
      {} as JournalVoucherAccountingService,
      settlementService,
    );
    await auditService.recordView({ id: 1, companyId: 17, role: AppRole.SUPER_ADMIN, permissions: [] } as never, '5', mode);
    expect(core.createAuditLog).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: 1,
        companyId: 17,
        entityType: 'JournalVoucher',
        entityId: '5',
        action: 'VIEW',
        metadata: expect.objectContaining({ mode, module: 'Journal Voucher', referenceNo: 'JV000005' }),
      }),
    });
  });

  it.each([true, false])('creates JV with correct numbering, audit and ledger status for approval setup = %s', async (hasWorkflow) => {
    const status = hasWorkflow ? JournalVoucherStatus.FOR_APPROVAL : JournalVoucherStatus.POSTED;
    const transactionNo = hasWorkflow ? 'JVTMP-000001' : 'JV000001';
    const saved = { id: 5n, status, transactionNo, branchUnitId: 2, cvId: null, dvId: 8n };
    const autoCloseAfterLiquidation = jest.fn().mockResolvedValue(undefined);
    const prisma = {
      approvalRule: { findFirst: jest.fn().mockResolvedValue(hasWorkflow ? { id: 'rule' } : null) },
      journalVoucher: { create: jest.fn().mockResolvedValue(saved), findUniqueOrThrow: jest.fn().mockResolvedValue(saved) },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation((callback: (tx: unknown) => Promise<unknown>) => callback(prisma));
    const postingService = new JournalVoucherService(
      { persistence: prisma } as never,
      { assertCompanyAccess: jest.fn(), numberingReferences: jest.fn() } as never,
      {} as CompanyCurrencyService,
      { validateSubmittedPayload: jest.fn() } as never,
      { getLiquidationSourceBalance: sourceBalance, autoCloseAfterLiquidation } as unknown as CashAdvanceSettlementService,
    );
    const internals = postingService as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    jest.spyOn(internals, 'resolveBranchUnitId').mockResolvedValue(2);
    jest
      .spyOn(internals, 'normalizeVoucherInput')
      .mockResolvedValue({ currencyCode: 'PHP', exchangeRate: 1, documentDate: new Date('2026-10-29'), remarks: 'Medical bills' });
    jest.spyOn(internals, 'resolveSourceVoucherLink').mockResolvedValue({ cvId: null, dvId: 8n });
    jest.spyOn(internals, 'resolveJournalVoucherLines').mockResolvedValue([]);
    const resolveNumber = jest.spyOn(internals, 'resolveTransactionNumberForCreate').mockResolvedValue('JV000001');
    const replaceEntries = jest.spyOn(internals, 'replaceJournalEntries').mockResolvedValue(undefined);
    jest.spyOn(internals, 'recordFinancialAudit').mockResolvedValue(undefined);
    jest.spyOn(internals, 'attachJournalEntries').mockResolvedValue([saved]);
    jest.spyOn(internals, 'mapVoucherWithAuditUsers').mockResolvedValue(saved);
    const findNumber = jest.spyOn(numbering, 'findTransactionNumberForCompanyBranch').mockResolvedValue({ inputMode: 'AUTO' } as never);
    const temporaryNumber = jest.spyOn(numbering, 'generateTemporaryTransactionNumberForCompanyBranch').mockResolvedValue('JVTMP-000001');
    try {
      await postingService.create(
        { id: 1, companyId: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as never,
        { status: JournalVoucherStatus.FOR_APPROVAL, documentDate: '2026-10-29', lines: [] } as never,
      );
      expect(prisma.journalVoucher.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          status,
          transactionNo,
          temporaryId: hasWorkflow ? 'JVTMP-000001' : null,
          postedAt: hasWorkflow ? null : expect.any(Date),
          postedByUserId: hasWorkflow ? null : 1,
        }),
      });
      expect(replaceEntries).toHaveBeenCalledWith(prisma, expect.objectContaining({ status, transactionNo }));
      expect(autoCloseAfterLiquidation).toHaveBeenCalledTimes(hasWorkflow ? 0 : 1);
      if (!hasWorkflow) {
        expect(autoCloseAfterLiquidation).toHaveBeenCalledWith(prisma, expect.objectContaining({ id: 1 }), saved);
        expect(replaceEntries.mock.invocationCallOrder[0]).toBeLessThan(autoCloseAfterLiquidation.mock.invocationCallOrder[0]);
      }
      expect(resolveNumber).toHaveBeenCalledTimes(hasWorkflow ? 0 : 1);
    } finally {
      findNumber.mockRestore();
      temporaryNumber.mockRestore();
    }
  });

  const service = new JournalVoucherService(
    ...booksPersistence({}),
    {} as CompanyCurrencyService,
    {} as JournalVoucherAccountingService,
    settlementService,
  ) as unknown as JournalVoucherServiceInternals;

  it('allows only JV lifecycle transitions supported by the workflow', () => {
    const allowedTransitions: Array<[JournalVoucherStatus, JournalVoucherStatus]> = [
      [JournalVoucherStatus.DRAFT, JournalVoucherStatus.CANCELLED],
      [JournalVoucherStatus.DRAFT, JournalVoucherStatus.FOR_APPROVAL],
      [JournalVoucherStatus.FOR_APPROVAL, JournalVoucherStatus.CANCELLED],
      [JournalVoucherStatus.FOR_APPROVAL, JournalVoucherStatus.DISAPPROVED],
      [JournalVoucherStatus.FOR_APPROVAL, JournalVoucherStatus.POSTED],
      [JournalVoucherStatus.DRAFT, JournalVoucherStatus.POSTED],
      [JournalVoucherStatus.CANCELLED, JournalVoucherStatus.FOR_APPROVAL],
      [JournalVoucherStatus.DISAPPROVED, JournalVoucherStatus.FOR_APPROVAL],
    ];

    for (const [currentStatus, targetStatus] of allowedTransitions) {
      expect(() => service.ensureStatusTransitionAllowed(currentStatus, targetStatus)).not.toThrow();
    }

    expect(() => service.ensureStatusTransitionAllowed(JournalVoucherStatus.POSTED, JournalVoucherStatus.DRAFT)).toThrow(BadRequestException);
    expect(() => service.ensureStatusTransitionAllowed(JournalVoucherStatus.POSTED, JournalVoucherStatus.FOR_APPROVAL)).toThrow(BadRequestException);
    expect(() => service.ensureStatusTransitionAllowed(JournalVoucherStatus.CANCELLED, JournalVoucherStatus.POSTED)).toThrow(BadRequestException);
  });

  it.each([true, false])('resolves JV submission using active approval setup = %s', async (hasWorkflow) => {
    const findFirst = jest.fn().mockResolvedValue(hasWorkflow ? { id: 'jv-workflow' } : null);
    const submissionService = new JournalVoucherService(
      ...booksPersistence({ approvalRule: { findFirst } }),
      {} as CompanyCurrencyService,
      {} as JournalVoucherAccountingService,
      settlementService,
    ) as unknown as JournalVoucherServiceInternals;
    await expect(submissionService.resolveApprovalAwareSubmissionStatus(17, JournalVoucherStatus.FOR_APPROVAL)).resolves.toBe(
      hasWorkflow ? JournalVoucherStatus.FOR_APPROVAL : JournalVoucherStatus.POSTED,
    );
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: 17,
          moduleScope: 'JV',
          status: 'Active',
          approverSetup: { status: 'Active', approvers: { some: {} } },
        }),
      }),
    );
    findFirst.mockClear();
    await expect(submissionService.resolveApprovalAwareSubmissionStatus(17, JournalVoucherStatus.DRAFT)).resolves.toBe(JournalVoucherStatus.DRAFT);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('maps persisted JV statuses to journal entry status labels', () => {
    expect(service.getJournalEntryStatus(JournalVoucherStatus.DRAFT)).toBe('Draft');
    expect(service.getJournalEntryStatus(JournalVoucherStatus.FOR_APPROVAL)).toBe('For Approval');
    expect(service.getJournalEntryStatus(JournalVoucherStatus.POSTED)).toBe('Posted');
    expect(service.getJournalEntryStatus(JournalVoucherStatus.DISAPPROVED)).toBe('Disapproved');
    expect(service.getJournalEntryStatus(JournalVoucherStatus.CANCELLED)).toBe('Cancelled');
  });

  it('filters JVs by the saved payment voucher source', async () => {
    await expect(service.buildListWhere(17, 4, { sourceVoucherKind: 'CV', sourceVoucherNo: 'CV-001' })).resolves.toMatchObject({
      companyId: 17,
      branchUnitId: 4,
      details: { some: { source: 'CV', voucherNo: 'CV-001' } },
    });
  });

  it.each(['CV', 'DV'] as const)('uses the %s foreign key before source-number snapshots', async (sourceVoucherKind) => {
    const where = await service.buildListWhere(17, 4, { sourceVoucherKind, sourceVoucherId: '31', sourceVoucherNo: 'An old snapshot' });
    expect(where).toMatchObject({ companyId: 17, branchUnitId: 4, [sourceVoucherKind === 'CV' ? 'cvId' : 'dvId']: 31n });
    expect(where).not.toHaveProperty('sourceDetails');
  });

  it('links a copied JV to the posted voucher in its company and branch', async () => {
    const findCashVoucher = jest.fn().mockResolvedValue({ id: 31n });
    const findDisbursementVoucher = jest.fn().mockResolvedValue({ id: 42n });
    const tx = {
      cashVoucher: { findFirst: findCashVoucher },
      disbursementVoucher: { findFirst: findDisbursementVoucher },
    } as unknown as Prisma.TransactionClient;

    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source: 'CV', voucherNo: 'CV-001' }])).resolves.toEqual({ cvId: 31n, dvId: null });
    expect(findCashVoucher).toHaveBeenCalledWith({
      where: { companyId: 17, branchUnitId: 4, transactionNo: 'CV-001', status: 'POSTED', deletedAt: null },
      select: { id: true, referenceModule: true },
    });

    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source: 'DV', voucherNo: 'DV-001' }])).resolves.toEqual({ cvId: null, dvId: 42n });
    expect(findDisbursementVoucher).toHaveBeenCalledWith({
      where: { companyId: 17, branchUnitId: 4, transactionNo: 'DV-001', status: 'POSTED', deletedAt: null },
      select: { id: true, referenceModule: true },
    });
  });

  it.each(['CV', 'DV'] as const)('rejects reusing a %s Cash Advance release already linked to an active JV', async (source) => {
    const usedBy = jest.fn().mockResolvedValue({ transactionNo: 'JV000001' });
    const executeRaw = jest.fn().mockResolvedValue(1);
    const tx = {
      cashVoucher: { findFirst: jest.fn().mockResolvedValue({ id: 31n, referenceModule: 'Employee Advance' }) },
      disbursementVoucher: { findFirst: jest.fn().mockResolvedValue({ id: 31n, referenceModule: 'Employee Advance' }) },
      journalVoucher: { findFirst: usedBy },
      $executeRaw: executeRaw,
    } as unknown as Prisma.TransactionClient;
    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source, voucherNo: `${source}000001` }])).rejects.toThrow(
      'already used by Journal Voucher JV000001',
    );
    expect(usedBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: 17,
          branchUnitId: 4,
          status: { in: ['DRAFT', 'FOR_APPROVAL'] },
          OR: [source === 'CV' ? { cvId: 31n } : { dvId: 31n }, { details: { some: { source, voucherNo: `${source}000001` } } }],
        },
      }),
    );
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(usedBy.mock.invocationCallOrder[0]);
  });

  it('allows an existing JV to keep its own Cash Advance source and ignores cancelled or disapproved reservations', async () => {
    const usedBy = jest.fn().mockResolvedValue(null);
    const tx = {
      disbursementVoucher: { findFirst: jest.fn().mockResolvedValue({ id: 31n, referenceModule: 'Employee Advance' }) },
      journalVoucher: { findFirst: usedBy },
      $executeRaw: jest.fn().mockResolvedValue(1),
    } as unknown as Prisma.TransactionClient;
    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source: 'DV', voucherNo: 'DV000001' }], 71n)).resolves.toEqual({ cvId: null, dvId: 31n });
    expect(usedBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { not: 71n },
          status: { in: ['DRAFT', 'FOR_APPROVAL'] },
        }),
      }),
    );
  });

  it('allows the remaining balance for another JV and rejects stale or depleted amounts', async () => {
    const tx = {
      disbursementVoucher: { findFirst: jest.fn().mockResolvedValue({ id: 31n, referenceModule: 'Employee Advance' }) },
      journalVoucher: { findFirst: jest.fn().mockResolvedValue(null) },
      $executeRaw: jest.fn().mockResolvedValue(1),
    } as unknown as Prisma.TransactionClient;
    sourceBalance.mockResolvedValueOnce(new Prisma.Decimal(2500));
    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source: 'DV', voucherNo: 'DV000001', debit: 2500 }])).resolves.toEqual({
      cvId: null,
      dvId: 31n,
    });
    sourceBalance.mockResolvedValueOnce(new Prisma.Decimal(2500));
    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source: 'DV', voucherNo: 'DV000001', debit: 10000 }])).rejects.toThrow(
      'only 2500.00 remaining',
    );
    sourceBalance.mockResolvedValueOnce(new Prisma.Decimal(0));
    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source: 'DV', voucherNo: 'DV000001', debit: 2500 }])).rejects.toThrow(
      'no remaining Cash Advance balance',
    );
  });

  it('rejects missing or multiple copied voucher references', async () => {
    const tx = {
      cashVoucher: { findFirst: jest.fn().mockResolvedValue(null) },
      disbursementVoucher: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as Prisma.TransactionClient;

    await expect(service.resolveSourceVoucherLink(tx, 17, 4, [{ source: 'CV', voucherNo: 'CV-404' }])).rejects.toThrow(BadRequestException);
    await expect(
      service.resolveSourceVoucherLink(tx, 17, 4, [
        { source: 'CV', voucherNo: 'CV-001' },
        { source: 'DV', voucherNo: 'DV-001' },
      ]),
    ).rejects.toThrow(BadRequestException);
  });

  it('locks journal-number allocation before reading the latest JV journal number', async () => {
    const executeRaw = jest.fn<Promise<number>, unknown[]>().mockResolvedValue(1);
    const aggregate = jest.fn<Promise<{ _max: { jeno: bigint | null } }>, [args: unknown]>().mockResolvedValue({ _max: { jeno: 41n } });
    const transaction = {
      $executeRaw: executeRaw,
      journalEntryHeader: { aggregate },
    } as unknown as Prisma.TransactionClient;

    const result = await service.resolveNextJournalEntryNo(transaction, 17);

    expect(result).toBe(42n);
    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(Array.from(executeRaw.mock.calls[0][0] as TemplateStringsArray)).toEqual(['SELECT pg_advisory_xact_lock(', ')']);
    expect(executeRaw.mock.calls[0][1]).toBe((7082n << 32n) + 17n);
    expect(aggregate).toHaveBeenCalledWith({
      where: { companyId: 17 },
      _max: { jeno: true },
    });
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(aggregate.mock.invocationCallOrder[0]);
  });
});
